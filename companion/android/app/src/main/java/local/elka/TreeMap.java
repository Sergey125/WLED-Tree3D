package local.elka;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.IOException;

final class TreeMap {
    final int count;
    final LedVisuals.Point[] points;

    private TreeMap(int count, LedVisuals.Point[] points) {
        this.count = count;
        this.points = points;
    }

    static TreeMap load(Context context) throws Exception {
        return parse(CalibrationStore.activeMap(context));
    }

    static TreeMap parse(String data) throws Exception {
        JSONObject json = new JSONObject(data);
        int count = json.getInt("count");
        JSONArray leds = json.getJSONArray("points");
        if (json.getInt("version") != 1 || !"tree_height".equals(json.getString("units"))
                || count < 1 || count > 65536 || leds.length() < 1 || leds.length() > count) {
            throw new IOException("Повреждённая или пустая карта ёлки.");
        }
        LedVisuals.Point[] points = new LedVisuals.Point[leds.length()];
        boolean[] used = new boolean[count];
        for (int i = 0; i < points.length; i++) {
            JSONObject led = leds.getJSONObject(i);
            int index = led.getInt("index");
            JSONArray xyz = led.getJSONArray("xyz");
            double x = xyz.getDouble(0), y = xyz.getDouble(1), z = xyz.getDouble(2);
            if (index < 0 || index >= count || used[index] || !Double.isFinite(x) || !Double.isFinite(y) || !Double.isFinite(z)) {
                throw new IOException("Некорректный индекс или координаты LED.");
            }
            used[index] = true;
            points[i] = new LedVisuals.Point(index, x, y, z);
        }
        return new TreeMap(count, points);
    }
}
