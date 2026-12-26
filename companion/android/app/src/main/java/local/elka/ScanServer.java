package local.elka;

import android.content.Context;
import android.util.Log;
import org.json.JSONObject;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class ScanServer implements AutoCloseable {
    private static final String JSON = "application/json; charset=utf-8";
    private final Context app;
    private final CalibrationStore store;
    private final ServerSocket server;
    private final ExecutorService workers = Executors.newFixedThreadPool(2);
    private final String prefix = "/" + UUID.randomUUID();
    private final String host;
    private WledOutput controller;

    ScanServer(Context context) throws IOException {
        app = context.getApplicationContext();
        store = new CalibrationStore(app);
        host = app.getSharedPreferences(PlaybackService.PREFS, Context.MODE_PRIVATE).getString("tree", WledOutput.TREE_DEFAULT);
        server = new ServerSocket(0, 8, InetAddress.getByAddress(new byte[]{127, 0, 0, 1}));
        new Thread(this::accept, "elka-scan-http").start();
    }

    String origin() { return "http://127.0.0.1:" + server.getLocalPort(); }
    String address() { return origin() + prefix + "/"; }

    private void accept() {
        while (!server.isClosed()) {
            Socket client = null;
            try {
                client = server.accept();
                Socket connection = client;
                workers.execute(() -> handle(connection));
            } catch (IOException | RuntimeException error) {
                if (client != null) try { client.close(); } catch (IOException ignored) {}
                if (!server.isClosed()) Log.w("ElkaScanner", "Local connection failed", error);
            }
        }
    }

    private void handle(Socket client) {
        try (Socket connection = client) {
            connection.setSoTimeout(5000);
            BufferedInputStream input = new BufferedInputStream(connection.getInputStream());
            OutputStream output = connection.getOutputStream();
            try {
                String[] request = line(input).split(" ");
                if (request.length != 3 || !request[1].startsWith(prefix + "/")) {
                    reply(output, 404, JSON, "{}");
                    return;
                }
                int size = 0;
                String mime = "";
                for (String header; !(header = line(input)).isEmpty();) {
                    int colon = header.indexOf(':');
                    if (colon < 0) continue;
                    String key = header.substring(0, colon);
                    if ("Content-Length".equalsIgnoreCase(key)) size = Integer.parseInt(header.substring(colon + 1).trim());
                    if ("Content-Type".equalsIgnoreCase(key)) mime = header.substring(colon + 1).trim();
                }
                String path = request[1].substring(prefix.length());
                if ("GET".equals(request[0])) get(path, output);
                else if ("POST".equals(request[0]) && mime.startsWith("application/json") && size > 0 && size <= 1_200_000) {
                    byte[] data = new byte[size];
                    int received = 0;
                    while (received < size) {
                        int n = input.read(data, received, size - received);
                        if (n < 0) throw new IOException("Неполный запрос.");
                        received += n;
                    }
                    post(path, new JSONObject(new String(data, StandardCharsets.UTF_8)), output);
                } else reply(output, 400, JSON, "{}");
            } catch (Exception | LinkageError error) {
                Log.w("ElkaScanner", "Request failed", error);
                String message = error.getMessage();
                json(output, 400, new JSONObject().put("error", message == null ? "Не удалось выполнить операцию." : message));
            }
        } catch (Exception ignored) {
            // Closing the camera page can drop a pending local request.
        }
    }

    private void get(String path, OutputStream output) throws Exception {
        switch (path) {
            case "/": asset(output, "scan/index.html", "text/html; charset=utf-8"); break;
            case "/camera.js": asset(output, "scan/camera.js", "text/javascript; charset=utf-8"); break;
            case "/decode.js": asset(output, "scan/decode.js", "text/javascript; charset=utf-8"); break;
            case "/map":
                try (InputStream template = app.getAssets().open("viewer.html")) {
                    String map = CalibrationStore.activeMap(app).replace("<", "\\u003c");
                    reply(output, 200, "text/html; charset=utf-8", WledOutput.readText(template).replace("__MAP__", map));
                }
                break;
            case "/info":
                JSONObject info = store.info();
                try {
                    WledOutput device = controller();
                    info.put("name", "WLED " + host).put("count", device.count).put("connected", true);
                } catch (Exception offline) {
                    info.put("name", "WLED " + host).put("connected", false);
                }
                json(output, 200, info);
                break;
            default: reply(output, 404, JSON, "{}");
        }
    }

    private void post(String path, JSONObject data, OutputStream output) throws Exception {
        switch (path) {
            case "/frame":
                frame(data);
                json(output, 200, new JSONObject());
                break;
            case "/view": json(output, 200, store.save(data, controller().count)); break;
            case "/calibration/build": json(output, 200, store.build(data)); break;
            case "/calibration/reset":
                store.reset();
                json(output, 200, new JSONObject());
                break;
            case "/calibration/restore":
                store.restore();
                json(output, 200, new JSONObject());
                break;
            default: reply(output, 404, JSON, "{}");
        }
    }

    private synchronized WledOutput controller() throws Exception {
        if (server.isClosed()) throw new IOException("Сканер закрыт.");
        if (controller == null) controller = new WledOutput(host);
        return controller;
    }

    private synchronized void frame(JSONObject data) throws Exception {
        WledOutput device = controller();
        Arrays.fill(device.frame, (byte) 0);
        if (data.has("bit")) {
            boolean verification = data.optBoolean("verify", false);
            int bits = verification ? 4 : Math.max(1, 32 - Integer.numberOfLeadingZeros(device.count - 1));
            int bit = data.getInt("bit"), level = level(data);
            boolean inverted = data.getBoolean("inverted");
            if (bit < 0 || bit >= bits) throw new IOException("Некорректный разряд LED.");
            for (int i = 0; i < device.count; i++) {
                int code = verification ? (i ^ (i >> 4) ^ (i >> 8) ^ (i >> 12)) & 15 : i;
                if (((code & (1 << bit)) != 0) != inverted) device.frame[i * 3 + (verification ? 0 : 1)] = (byte) level;
            }
        } else {
            int index = data.getInt("index");
            if (index < -2 || index >= device.count) throw new IOException("Некорректный номер LED.");
            if (index == -2) {
                for (int i = 1; i < device.frame.length; i += 3) device.frame[i] = 65;
            } else if (index >= 0) device.frame[index * 3 + 1] = (byte) level(data);
        }
        device.send();
        Thread.sleep(22);
        device.send();
    }

    private static int level(JSONObject data) throws Exception {
        int level = data.getInt("level");
        if (level < 1 || level > 255) throw new IOException("Некорректная яркость.");
        return level;
    }

    private void asset(OutputStream output, String name, String content) throws IOException {
        try (InputStream input = app.getAssets().open(name)) { reply(output, 200, content, WledOutput.readText(input)); }
    }

    private static void json(OutputStream output, int status, JSONObject body) throws IOException {
        reply(output, status, JSON, body.toString());
    }

    private static void reply(OutputStream output, int status, String mime, String answer) throws IOException {
        byte[] body = answer.getBytes(StandardCharsets.UTF_8);
        String header = "HTTP/1.1 " + status + (status == 200 ? " OK" : " Error") + "\r\nContent-Type: " + mime +
                "\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: " + body.length + "\r\n\r\n";
        output.write(header.getBytes(StandardCharsets.US_ASCII));
        output.write(body);
        output.flush();
    }

    private static String line(InputStream input) throws IOException {
        ByteArrayOutputStream line = new ByteArrayOutputStream();
        for (int c; (c = input.read()) != -1;) {
            if (c == '\n') return new String(line.toByteArray(), StandardCharsets.US_ASCII);
            if (c != '\r') line.write(c);
            if (line.size() > 8192) throw new IOException("Строка запроса слишком длинная.");
        }
        throw new IOException("Соединение закрыто.");
    }

    @Override public void close() {
        try { server.close(); } catch (IOException ignored) {}
        workers.shutdownNow();
        synchronized (this) {
            if (controller != null) {
                controller.close();
                controller = null;
            }
        }
    }
}
