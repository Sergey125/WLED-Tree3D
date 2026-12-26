package local.elka;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.media.MediaPlayer;
import android.media.projection.MediaProjectionConfig;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.Spinner;
import android.widget.Switch;
import android.widget.TextView;
import java.util.ArrayList;

public final class MainActivity extends Activity {
    private static final int PERMISSIONS = 20;
    private static final int PROJECTION = 21;
    private static final int AUDIO_FILE = 22;
    private static final int BG = Color.rgb(16, 25, 20);
    private static final int PANEL = Color.rgb(26, 43, 33);
    private static final int ACCENT = Color.rgb(180, 226, 170);
    private static final int INK = Color.rgb(233, 241, 233);
    private final Handler handler = new Handler(Looper.getMainLooper());
    private SharedPreferences settings;
    private TextView status;
    private Button start, microphone, stop, file, demo, network, scanner;
    private final ProgressBar[] meters = new ProgressBar[3];
    private boolean requesting, starting;
    private boolean requestMicrophone;
    private MediaPlayer filePlayer;
    private volatile boolean demoPlaying;
    private final Runnable refresh = new Runnable() {
        @Override public void run() {
            updateStatus();
            handler.postDelayed(this, 200);
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);
        settings = getSharedPreferences(PlaybackService.PREFS, MODE_PRIVATE);
        if (state != null) {
            requesting = state.getBoolean("requesting");
            requestMicrophone = state.getBoolean("requestMicrophone");
        }
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(BG);
        LinearLayout content = stack();
        scroll.addView(content);
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            android.graphics.Insets edges = Build.VERSION.SDK_INT >= 30 ? insets.getInsets(WindowInsets.Type.systemBars())
                    : android.graphics.Insets.of(0, insets.getSystemWindowInsetTop(), 0, insets.getSystemWindowInsetBottom());
            content.setPadding(dp(22) + edges.left, dp(22) + edges.top, dp(22) + edges.right, dp(24) + edges.bottom);
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
        setContentView(scroll);

        TextView title = label("Ёлка под музыку", 30, INK);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        content.addView(title);
        status = label("", 15, ACCENT);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        add(content, status, 10);

        LinearLayout options = stack();
        options.setBackground(rounded(PANEL));
        options.setPadding(dp(14), dp(12), dp(14), dp(14));
        add(content, options, 20);
        options.addView(label("Эффект", 14, INK));
        Spinner modes = new Spinner(this);
        String[] names = new String[LedVisuals.Mode.values().length];
        for (LedVisuals.Mode mode : LedVisuals.Mode.values()) names[mode.ordinal()] = mode.label;
        ArrayAdapter<String> adapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, names);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        modes.setAdapter(adapter);
        modes.setSelection(settings.getInt("mode", LedVisuals.Mode.STRIPES.ordinal()));
        modes.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                settings.edit().putInt("mode", position).apply();
            }
            @Override public void onNothingSelected(AdapterView<?> parent) {}
        });
        options.addView(modes);
        Switch automatic = new Switch(this);
        automatic.setText("Авточувствительность");
        automatic.setTextColor(INK);
        automatic.setChecked(settings.getBoolean("autoSensitivity", true));
        automatic.setOnCheckedChangeListener((button, checked) -> settings.edit().putBoolean("autoSensitivity", checked).apply());
        add(options, automatic, 8);
        addSlider(options, "Чувствительность", "sensitivity", 50, 250, 100);
        addSlider(options, "Яркость", "brightness", 5, 100, 40);

        LinearLayout levels = new LinearLayout(this);
        add(content, levels, 14);
        String[] labels = {"Низкие", "Средние", "Высокие"};
        int[] colors = {0xffff546f, 0xff6edba6, 0xff79a7ff};
        for (int i = 0; i < meters.length; i++) {
            LinearLayout column = stack();
            LinearLayout.LayoutParams slot = new LinearLayout.LayoutParams(0, -2, 1);
            if (i > 0) slot.leftMargin = dp(12);
            levels.addView(column, slot);
            column.addView(label(labels[i], 13, INK));
            ProgressBar meter = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
            meter.setMax(100);
            meter.setProgressTintList(ColorStateList.valueOf(colors[i]));
            column.addView(meter, new LinearLayout.LayoutParams(-1, dp(13)));
            meters[i] = meter;
        }
        start = button("Захватить звук телефона", true);
        start.setOnClickListener(v -> requestStart(false));
        add(content, start, 20);
        microphone = button("Использовать микрофон", false);
        microphone.setOnClickListener(v -> requestStart(true));
        add(content, microphone, 4);
        stop = button("Остановить", false);
        stop.setOnClickListener(v -> {
            starting = false;
            stopFile();
            stopService(new Intent(this, PlaybackService.class));
            updateStatus();
        });
        add(content, stop, 4);
        file = button("Открыть аудиофайл", false);
        file.setOnClickListener(v -> {
            if (filePlayer != null) stopFile();
            else startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("audio/*")
                    .addCategory(Intent.CATEGORY_OPENABLE), AUDIO_FILE);
        });
        add(content, file, 10);
        demo = button("Тестовый ритм", false);
        demo.setOnClickListener(v -> playDemo());
        add(content, demo, 10);
        Button map = button("Открыть 3D-карту", false);
        map.setOnClickListener(v -> startActivity(new Intent(this, MapActivity.class)));
        add(content, map, 4);
        scanner = button("Съёмка и 3D-калибровка", false);
        scanner.setOnClickListener(v -> startActivity(new Intent(this, ScanActivity.class)));
        add(content, scanner, 4);
        network = button("Адреса гирлянд", false);
        network.setOnClickListener(v -> changeAddresses());
        add(content, network, 4);
        updateStatus();
    }

    private void requestStart(boolean useMicrophone) {
        if (requesting || starting || PlaybackService.active) return;
        requesting = true;
        requestMicrophone = useMicrophone;
        ArrayList<String> permissions = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            permissions.add(Manifest.permission.RECORD_AUDIO);
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            permissions.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        updateStatus();
        if (!permissions.isEmpty()) requestPermissions(permissions.toArray(new String[0]), PERMISSIONS);
        else beginCapture();
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != PERMISSIONS) return;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) beginCapture();
        else {
            requesting = false;
            PlaybackService.status = "Разрешите запись звука для захвата воспроизведения Android.";
            updateStatus();
        }
    }

    private void beginCapture() {
        if (requestMicrophone) {
            launchCapture(new Intent(this, PlaybackService.class).putExtra(PlaybackService.EXTRA_MICROPHONE, true));
            return;
        }
        MediaProjectionManager manager = getSystemService(MediaProjectionManager.class);
        Intent consent = Build.VERSION.SDK_INT >= 34
                ? manager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
                : manager.createScreenCaptureIntent();
        startActivityForResult(consent, PROJECTION);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == AUDIO_FILE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null && PlaybackService.active) playFile(data);
            return;
        }
        if (requestCode != PROJECTION) return;
        requesting = false;
        if (resultCode == RESULT_OK && data != null) {
            launchCapture(new Intent(this, PlaybackService.class).putExtra(PlaybackService.EXTRA_TOKEN, data));
        } else {
            PlaybackService.status = "Захват звука отменён.";
        }
        updateStatus();
    }

    private void launchCapture(Intent intent) {
        requesting = false;
        starting = true;
        try {
            startForegroundService(intent);
            handler.postDelayed(() -> { starting = false; updateStatus(); }, 1800);
        } catch (RuntimeException error) {
            PlaybackService.status = "Не удалось запустить захват: " + error.getMessage();
            starting = false;
        }
        updateStatus();
    }

    private void updateStatus() {
        boolean active = PlaybackService.active;
        if (active) starting = false;
        String text = requesting ? "Жду разрешения Android…" : starting ? "Запускаю захват…" : PlaybackService.status;
        if (!text.contentEquals(status.getText())) status.setText(text);
        start.setEnabled(!active && !requesting && !starting);
        microphone.setEnabled(start.isEnabled());
        stop.setEnabled(active || starting);
        network.setEnabled(!active && !starting);
        scanner.setEnabled(!active && !starting);
        if (!active && filePlayer != null) stopFile();
        file.setEnabled(active && !demoPlaying);
        demo.setEnabled(active && !demoPlaying && filePlayer == null);
        meters[0].setProgress(Math.round(100 * PlaybackService.low));
        meters[1].setProgress(Math.round(100 * PlaybackService.mid));
        meters[2].setProgress(Math.round(100 * PlaybackService.high));
    }

    private void playFile(Intent data) {
        stopFile();
        MediaPlayer player = new MediaPlayer();
        filePlayer = player;
        try {
            player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL).build());
            player.setDataSource(this, data.getData());
            player.setOnPreparedListener(ready -> {
                if (ready == filePlayer && PlaybackService.active) ready.start();
            });
            player.setOnCompletionListener(finished -> stopFile());
            player.setOnErrorListener((failed, what, extra) -> {
                stopFile();
                new AlertDialog.Builder(this).setMessage("Android не смог воспроизвести этот файл.")
                        .setPositiveButton("OK", null).show();
                return true;
            });
            file.setText("Остановить аудиофайл");
            player.prepareAsync();
        } catch (Exception error) {
            stopFile();
            new AlertDialog.Builder(this).setMessage("Не удалось открыть аудиофайл.").setPositiveButton("OK", null).show();
        }
    }

    private void stopFile() {
        if (filePlayer != null) {
            filePlayer.release();
            filePlayer = null;
        }
        if (file != null) file.setText("Открыть аудиофайл");
    }

    private void changeAddresses() {
        LinearLayout fields = stack();
        fields.setPadding(dp(20), 0, dp(20), 0);
        EditText tree = addressField(fields, "Ёлка", settings.getString("tree", WledOutput.TREE_DEFAULT));
        EditText strip = addressField(fields, "Лента", settings.getString("strip", WledOutput.STRIP_DEFAULT));
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle("Адреса гирлянд").setView(fields)
                .setNegativeButton("Отмена", null).setPositiveButton("Сохранить", null).create();
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String a = tree.getText().toString().trim();
            String b = strip.getText().toString().trim();
            try { WledOutput.validateAddress(a); } catch (IllegalArgumentException error) { tree.setError(error.getMessage()); return; }
            if (!b.isEmpty()) {
                try { WledOutput.validateAddress(b); } catch (IllegalArgumentException error) { strip.setError(error.getMessage()); return; }
            }
            if (a.equals(b)) { strip.setError("Нужен другой адрес."); return; }
            settings.edit().putString("tree", a).putString("strip", b).apply();
            dialog.dismiss();
        });
    }

    private EditText addressField(LinearLayout view, String name, String value) {
        add(view, label(name, 14, INK), 8);
        EditText field = new EditText(this);
        field.setSingleLine(true);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        field.setText(value);
        view.addView(field);
        return field;
    }

    private void playDemo() {
        if (demoPlaying || !PlaybackService.active) return;
        demoPlaying = true;
        updateStatus();
        new Thread(() -> {
            short[] kick = new short[AudioAnalysis.RATE / 2];
            for (int i = 0; i < kick.length; i++) {
                double t = i / (double) AudioAnalysis.RATE;
                double envelope = Math.min(1, t * 280) * Math.exp(-t * 13);
                double tone = Math.sin(2 * Math.PI * 67 * t) + 0.26 * Math.sin(2 * Math.PI * 720 * t);
                kick[i] = (short) (5800 * envelope * tone);
            }
            AudioAttributes attributes = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL).build();
            AudioFormat format = new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(AudioAnalysis.RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build();
            AudioTrack track = null;
            try {
                track = new AudioTrack.Builder().setAudioAttributes(attributes).setAudioFormat(format)
                        .setBufferSizeInBytes(kick.length * 2).setTransferMode(AudioTrack.MODE_STREAM).build();
                track.setVolume(0.35f);
                track.play();
                for (int beat = 0; beat < 14 && PlaybackService.active; beat++) {
                    if (track.write(kick, 0, kick.length) < 0) break;
                }
            } catch (RuntimeException ignored) {
                // The capture and effects can continue with another media source.
            } finally {
                if (track != null) track.release();
                demoPlaying = false;
            }
        }, "elka-demo").start();
    }

    private void addSlider(LinearLayout content, String label, String key, int min, int max, int initial) {
        TextView value = label("", 14, INK);
        add(content, value, 8);
        SeekBar slider = new SeekBar(this);
        slider.setMin(min);
        slider.setMax(max);
        slider.setProgress(settings.getInt(key, initial));
        slider.setContentDescription(label);
        slider.setProgressTintList(ColorStateList.valueOf(ACCENT));
        slider.setThumbTintList(ColorStateList.valueOf(ACCENT));
        value.setText(label + "  " + slider.getProgress() + "%");
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar bar, int progress, boolean fromUser) {
                value.setText(label + "  " + progress + "%");
                if (fromUser) settings.edit().putInt(key, progress).apply();
            }
            @Override public void onStartTrackingTouch(SeekBar bar) {}
            @Override public void onStopTrackingTouch(SeekBar bar) {}
        });
        content.addView(slider);
    }

    private LinearLayout stack() {
        LinearLayout result = new LinearLayout(this);
        result.setOrientation(LinearLayout.VERTICAL);
        return result;
    }

    private void add(LinearLayout stack, View view, int top) {
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-1, -2);
        layout.topMargin = dp(top);
        stack.addView(view, layout);
    }

    private Button button(String text, boolean primary) {
        Button button = new Button(this);
        button.setText(text);
        button.setAllCaps(false);
        button.setMinHeight(dp(48));
        button.setBackgroundTintList(ColorStateList.valueOf(primary ? ACCENT : PANEL));
        button.setTextColor(primary ? BG : INK);
        return button;
    }

    private GradientDrawable rounded(int fill) {
        GradientDrawable background = new GradientDrawable();
        background.setColor(fill);
        background.setCornerRadius(dp(12));
        return background;
    }

    private TextView label(String text, int size, int color) {
        TextView label = new TextView(this);
        label.setText(text);
        label.setTextSize(size);
        label.setTextColor(color);
        return label;
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    @Override protected void onResume() { super.onResume(); handler.post(refresh); }
    @Override protected void onPause() { handler.removeCallbacks(refresh); super.onPause(); }
    @Override protected void onDestroy() { stopFile(); super.onDestroy(); }
    @Override protected void onSaveInstanceState(Bundle state) {
        state.putBoolean("requesting", requesting);
        state.putBoolean("requestMicrophone", requestMicrophone);
        super.onSaveInstanceState(state);
    }
}
