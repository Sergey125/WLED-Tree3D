package local.elka;

import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;

final class WledOutput implements AutoCloseable {
    static final String TREE_DEFAULT = "192.168.0.49";
    static final String STRIP_DEFAULT = "192.168.0.51";
    private static final int PACKET_LEDS = 480;
    final int count;
    final byte[] frame;
    private final DatagramSocket socket;
    private final DatagramPacket packet;
    private final byte[] packetBytes = new byte[4 + PACKET_LEDS * 3];

    WledOutput(String address) throws Exception {
        validateAddress(address);
        JSONObject info = request(address, "info");
        count = info.getJSONObject("leds").getInt("count");
        int port = info.getInt("udpport");
        if (count < 1 || count > 65536 || port < 1 || port > 65535) throw new IOException("Некорректный ответ WLED: " + address);
        if (request(address, "state").optInt("lor") != 0) throw new IOException("Уберите Live override в WLED: " + address);
        frame = new byte[count * 3];
        packet = new DatagramPacket(packetBytes, packetBytes.length, InetAddress.getByName(address), port);
        socket = new DatagramSocket();
    }

    void send() throws IOException {
        packetBytes[0] = 4;
        packetBytes[1] = 2;
        for (int first = 0; first < count; first += PACKET_LEDS) {
            int length = Math.min(PACKET_LEDS, count - first) * 3;
            packetBytes[2] = (byte) (first >>> 8);
            packetBytes[3] = (byte) first;
            System.arraycopy(frame, first * 3, packetBytes, 4, length);
            packet.setLength(4 + length);
            socket.send(packet);
        }
    }

    static void validateAddress(String address) {
        if (!address.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}")) throw new IllegalArgumentException("Укажите IPv4-адрес WLED.");
        for (String part : address.split("\\.")) {
            if (Integer.parseInt(part) > 255) throw new IllegalArgumentException("Некорректный IPv4-адрес: " + address);
        }
    }

    private static JSONObject request(String host, String path) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL("http://" + host + "/json/" + path).openConnection();
        connection.setConnectTimeout(2000);
        connection.setReadTimeout(2000);
        connection.setInstanceFollowRedirects(false);
        try (InputStream input = connection.getInputStream()) {
            return new JSONObject(readText(input));
        } finally {
            connection.disconnect();
        }
    }

    static String readText(InputStream input) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[4096];
        for (int read; (read = input.read(buffer)) != -1;) output.write(buffer, 0, read);
        return new String(output.toByteArray(), StandardCharsets.UTF_8);
    }

    @Override public void close() { socket.close(); }
}
