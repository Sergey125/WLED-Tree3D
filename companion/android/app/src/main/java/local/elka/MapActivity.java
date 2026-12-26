package local.elka;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;
import android.widget.TextView;
import java.io.InputStream;

public final class MapActivity extends Activity {
    private WebView viewer;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        try (InputStream template = getAssets().open("viewer.html")) {
            String html = WledOutput.readText(template).replace("__MAP__", CalibrationStore.activeMap(this).replace("<", "\\u003c"));
            viewer = new WebView(this);
            viewer.getSettings().setJavaScriptEnabled(true);
            viewer.getSettings().setBlockNetworkLoads(true);
            setContentView(viewer);
            viewer.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
        } catch (Exception error) {
            TextView message = new TextView(this);
            message.setText("Не удалось открыть карту: " + error.getMessage());
            setContentView(message);
        }
    }

    @Override protected void onDestroy() {
        if (viewer != null) viewer.destroy();
        super.onDestroy();
    }
}
