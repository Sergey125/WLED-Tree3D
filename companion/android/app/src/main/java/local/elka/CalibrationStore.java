package local.elka;

import android.content.Context;
import android.util.AtomicFile;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

final class CalibrationStore {
    private static final String MAP = "map.json";
    private static final int MAX_VIEWS = 24;
    private final Context app;
    private final File root, current, backups;

    CalibrationStore(Context context) {
        app = context.getApplicationContext();
        root = new File(app.getFilesDir(), "calibration");
        current = new File(root, "current");
        backups = new File(root, "backups");
    }

    static String activeMap(Context context) throws IOException {
        CalibrationStore store = new CalibrationStore(context);
        try (InputStream data = new AtomicFile(new File(store.current, MAP)).openRead()) {
            return WledOutput.readText(data);
        } catch (java.io.FileNotFoundException missing) {
            try (InputStream data = context.getAssets().open(MAP)) { return WledOutput.readText(data); }
        }
    }

    synchronized JSONObject info() throws Exception {
        File[] views = captures();
        JSONObject response = new JSONObject().put("calibration", true).put("views", views.length)
                .put("backup", lastBackup() != null).put("custom_map", new File(current, MAP).isFile());
        JSONObject map = new JSONObject(activeMap(app));
        double height = map.optDouble("tree_height_cm", 180);
        double spacing = map.optDouble("max_led_spacing_cm", 20);
        response.put("count", map.getInt("count")).put("tree_height_cm", height).put("max_led_spacing_cm", spacing)
                .put("interpolate", map.optBoolean("interpolate_missing", true)).put("step_over_height", spacing / height);
        if (views.length > 0) response.put("last_photo", read(views[views.length - 1]).optString("photo", ""));
        return response;
    }

    synchronized JSONObject save(JSONObject data, int count) throws Exception {
        File[] views = captures();
        if (views.length >= MAX_VIEWS) throw new IOException("Сохранено 24 ракурса. Соберите карту или сбросьте начатую калибровку.");
        JSONArray size = data.getJSONArray("size");
        int width = size.getInt(0), height = size.getInt(1);
        if (width < 1 || height < 1 || width > 4096 || height > 4096) throw new IOException("Некорректный размер кадра.");
        if (views.length > 0) {
            JSONObject first = read(views[0]);
            JSONArray original = first.getJSONArray("size");
            if (first.getInt("count") != count || width != original.getInt(0) || height != original.getInt(1)) {
                throw new IOException("Размер кадра или число LED изменились. Начните новую калибровку после сброса.");
            }
        }
        coordinate(data.getJSONArray("top"), width, height);
        coordinate(data.getJSONArray("base"), width, height);
        JSONObject points = data.getJSONObject("points");
        if (points.length() < 12 || points.length() > count) throw new IOException("В кадре должно быть не менее 12 распознанных LED.");
        java.util.Iterator<String> keys = points.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            int index = Integer.parseInt(key);
            if (!key.equals(Integer.toString(index)) || index < 0 || index >= count) throw new IOException("Некорректный номер LED.");
            coordinate(points.getJSONArray(key), width, height);
        }
        data.put("count", count);
        String photo = data.optString("photo", "");
        if (!photo.isEmpty() && (!photo.startsWith("data:image/jpeg;base64,") || photo.length() > 900000)) data.remove("photo");
        Files.createDirectories(current.toPath());
        String name = "view-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 6) + ".json";
        write(new File(current, name), data.toString());
        return new JSONObject().put("file", name);
    }

    synchronized JSONObject build(JSONObject data) throws Exception {
        double height = data.getDouble("height"), spacing = data.getDouble("spacing");
        if (!(height >= 30 && height <= 1000 && spacing >= 1 && spacing <= 100)) throw new IOException("Проверьте высоту и шаг LED.");
        File[] files = captures();
        if (files.length < 2) throw new IOException("Нужно снять хотя бы два ракурса.");
        List<CalibrationSolver.View> views = new ArrayList<>();
        for (File file : files) views.add(CalibrationSolver.View.read(file.getName(), read(file)));
        JSONObject map = CalibrationSolver.solve(views, height, spacing, data.optBoolean("interpolate", true));
        TreeMap.parse(map.toString());
        write(new File(current, MAP), map.toString());
        int measured = map.getInt("measured");
        int total = map.getJSONArray("points").length();
        return new JSONObject().put("measured", measured).put("interpolated", total - measured).put("total", total);
    }

    synchronized void reset() throws IOException { archiveCurrent(); }

    synchronized void restore() throws IOException {
        File source = lastBackup();
        if (source == null) throw new IOException("Резервных копий пока нет.");
        File displaced = archiveCurrent();
        try {
            move(source, current);
        } catch (IOException error) {
            if (displaced != null) move(displaced, current);
            throw error;
        }
    }

    private File archiveCurrent() throws IOException {
        if (!current.exists()) return null;
        Files.createDirectories(backups.toPath());
        File destination = new File(backups, System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 6));
        move(current, destination);
        return destination;
    }

    private File lastBackup() {
        File[] dirs = backups.listFiles(File::isDirectory);
        return dirs == null || dirs.length == 0 ? null : Arrays.stream(dirs).max(Comparator.comparing(File::getName)).orElse(null);
    }

    private File[] captures() {
        File[] files = current.listFiles((dir, name) -> name.startsWith("view-") && name.endsWith(".json"));
        if (files == null) return new File[0];
        Arrays.sort(files, Comparator.comparing(File::getName));
        return files;
    }

    private static void coordinate(JSONArray xy, int width, int height) throws Exception {
        double x = xy.getDouble(0), y = xy.getDouble(1);
        if (xy.length() != 2 || !(x >= 0 && x < width && y >= 0 && y < height)) throw new IOException("Точка за пределами кадра.");
    }

    private static JSONObject read(File file) throws Exception {
        return new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
    }

    private static void move(File from, File to) throws IOException { Files.move(from.toPath(), to.toPath(), StandardCopyOption.ATOMIC_MOVE); }

    private static void write(File file, String text) throws IOException {
        AtomicFile atomic = new AtomicFile(file);
        FileOutputStream output = atomic.startWrite();
        try {
            output.write(text.getBytes(StandardCharsets.UTF_8));
            atomic.finishWrite(output);
        } catch (IOException error) {
            atomic.failWrite(output);
            throw error;
        }
    }
}
