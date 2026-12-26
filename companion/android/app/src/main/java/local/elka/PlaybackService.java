package local.elka;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioPlaybackCaptureConfiguration;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Process;
import android.util.Log;
import java.io.IOException;

public final class PlaybackService extends Service {
    static final String PREFS = "elka";
    static final String EXTRA_TOKEN = "captureConsent";
    static final String EXTRA_MICROPHONE = "microphone";
    static final String STOP = "local.elka.STOP";
    private static final String CHANNEL = "elka-playback";
    private static final String TAG = "ElkaPlayback";
    private static final int NOTICE = 17;
    static volatile boolean active;
    static volatile String status = "Готово к захвату звука Android.";
    static volatile float low, mid, high;
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean running;
    private MediaProjection projection;
    private final MediaProjection.Callback projectionCallback = new MediaProjection.Callback() {
        @Override public void onStop() { stopCapture("Android завершил захват звука."); }
    };

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || STOP.equals(intent.getAction())) {
            stopCapture("Эффект остановлен.");
            return START_NOT_STICKY;
        }
        if (running) return START_NOT_STICKY;
        boolean microphone = intent.getBooleanExtra(EXTRA_MICROPHONE, false);
        Intent token = Build.VERSION.SDK_INT >= 33 ? intent.getParcelableExtra(EXTRA_TOKEN, Intent.class)
                : intent.getParcelableExtra(EXTRA_TOKEN);
        if (!microphone && token == null) {
            stopCapture("Нужно снова разрешить захват звука.");
            return START_NOT_STICKY;
        }
        try {
            int type = microphone && Build.VERSION.SDK_INT >= 30 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                    : microphone ? 0 : ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION;
            startForeground(NOTICE, notification(microphone), type);
            if (!microphone) {
                MediaProjectionManager manager = getSystemService(MediaProjectionManager.class);
                projection = manager.getMediaProjection(Activity.RESULT_OK, token);
                if (projection == null) throw new IllegalStateException("Android не выдал разрешение на захват.");
                projection.registerCallback(projectionCallback, main);
            }
            running = true;
            active = true;
            status = "Подключаюсь к контроллерам WLED…";
            MediaProjection capture = projection;
            new Thread(() -> drive(capture, microphone), "elka-audio").start();
        } catch (RuntimeException error) {
            Log.e(TAG, "Could not start playback capture", error);
            stopCapture("Захват: " + error.getMessage());
        }
        return START_NOT_STICKY;
    }

    private Notification notification(boolean microphone) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Захват звука для гирлянд", NotificationManager.IMPORTANCE_LOW));
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), flags);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, PlaybackService.class).setAction(STOP), flags);
        return new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_tree)
                .setContentTitle("Ёлка под музыку").setContentText(microphone ? "Включён микрофон телефона" : "Захват звука Android активен")
                .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
                .addAction(new Notification.Action.Builder(null, "Остановить", stop).build()).build();
    }

    private void drive(MediaProjection capture, boolean microphone) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO);
        SharedPreferences settings = getSharedPreferences(PREFS, MODE_PRIVATE);
        String treeHost = settings.getString("tree", WledOutput.TREE_DEFAULT);
        String stripHost = settings.getString("strip", WledOutput.STRIP_DEFAULT);
        WledOutput secondary = null;
        AudioRecord record = null;
        try (WledOutput tree = new WledOutput(treeHost)) {
            TreeMap map = TreeMap.load(this);
            if (tree.count != map.count) throw new IOException("Контроллер ёлки: " + tree.count + " LED, на карте: " + map.count + ".");
            String stripProblem = "";
            if (!stripHost.isEmpty()) {
                try {
                    secondary = new WledOutput(stripHost);
                } catch (Exception error) {
                    stripProblem = " · лента недоступна";
                    Log.w(TAG, "Strip unavailable: " + stripHost, error);
                }
            }
            if (!running) return;
            AudioPlaybackCaptureConfiguration configuration = microphone ? null
                    : new AudioPlaybackCaptureConfiguration.Builder(capture)
                        .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                        .addMatchingUsage(AudioAttributes.USAGE_GAME)
                        .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN).build();
            if (!microphone) record = openRecord(configuration, AudioFormat.CHANNEL_IN_STEREO);
            if (record == null) record = openRecord(configuration, AudioFormat.CHANNEL_IN_MONO);
            if (record == null) throw new IOException("Устройство не открыло AudioRecord.");
            record.startRecording();
            if (record.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IOException("Захват звука не начался.");
            int channels = record.getChannelCount();
            LedVisuals.Point[] line = secondary == null ? null : LedVisuals.line(secondary.count);
            SpatialEffects spatial = new SpatialEffects(map.points, line);
            AudioAnalysis analysis = new AudioAnalysis();
            short[] pcm = new short[AudioAnalysis.SAMPLES * channels];
            int filled = 0;
            long frames = 0;
            int silentFrames = 0;
            boolean heardAudio = false;
            LedVisuals.Mode[] modes = LedVisuals.Mode.values();
            String ready = (microphone ? "Микрофон" : "Звук Android") + " · ёлка " + map.points.length + " LED"
                    + (secondary == null ? stripProblem : " · лента " + secondary.count + " LED");
            status = ready;
            Log.i(TAG, ready);
            while (running) {
                int result = record.read(pcm, filled, pcm.length - filled, AudioRecord.READ_NON_BLOCKING);
                if (result < 0) throw new IOException("AudioRecord вернул код " + result + ".");
                filled += result;
                if (filled < pcm.length) {
                    if (result == 0) Thread.sleep(5);
                    continue;
                }
                filled = 0;
                analysis.update(pcm, channels, settings.getInt("sensitivity", 100) / 100f,
                        settings.getBoolean("autoSensitivity", true));
                low = analysis.low;
                mid = analysis.mid;
                high = analysis.high;
                if (Math.max(low, Math.max(mid, high)) > 0.045) {
                    if (silentFrames >= 60) status = ready;
                    silentFrames = 0;
                    if (!heardAudio) {
                        heardAudio = true;
                        Log.i(TAG, (microphone ? "Captured microphone audio" : "Captured Android playback audio")
                                + "; low=" + low + " mid=" + mid + " high=" + high);
                    }
                } else if (silentFrames < 60 && ++silentFrames == 60) {
                    status = microphone ? "Микрофон ждёт звука. " + ready
                            : "Системный захват получает тишину. Проверьте тестовый ритм или откройте аудиофайл.";
                }
                int modeIndex = settings.getInt("mode", LedVisuals.Mode.STRIPES.ordinal());
                LedVisuals.Mode mode = modes[modeIndex];
                float brightness = settings.getInt("brightness", 40) / 100f;
                double time = frames++ * AudioAnalysis.SAMPLES / (double) AudioAnalysis.RATE;
                byte[] stripFrame = secondary == null ? null : secondary.frame;
                if (!spatial.render(mode, analysis, time, brightness, tree.frame, stripFrame)) {
                    LedVisuals.render(mode, map.points, analysis, time, brightness, tree.frame);
                    if (line != null) LedVisuals.render(mode, line, analysis, time, brightness, stripFrame);
                }
                tree.send();
                if (secondary != null) secondary.send();
            }
        } catch (Exception error) {
            if (running) {
                Log.e(TAG, "Playback session failed", error);
                main.post(() -> { if (running) stopCapture("Ошибка: " + error.getMessage()); });
            }
        } finally {
            if (record != null) record.release();
            if (secondary != null) secondary.close();
        }
    }

    private static AudioRecord openRecord(AudioPlaybackCaptureConfiguration configuration, int mask) {
        final int encoding = AudioFormat.ENCODING_PCM_16BIT;
        int minimum = AudioRecord.getMinBufferSize(AudioAnalysis.RATE, mask, encoding);
        if (minimum <= 0) return null;
        try {
            AudioFormat format = new AudioFormat.Builder().setEncoding(encoding).setSampleRate(AudioAnalysis.RATE).setChannelMask(mask).build();
            AudioRecord.Builder builder = new AudioRecord.Builder().setAudioFormat(format)
                    .setBufferSizeInBytes(Math.max(minimum, AudioAnalysis.SAMPLES * 8));
            if (configuration == null) builder.setAudioSource(MediaRecorder.AudioSource.MIC);
            else builder.setAudioPlaybackCaptureConfig(configuration);
            AudioRecord record = builder.build();
            if (record.getState() == AudioRecord.STATE_INITIALIZED) return record;
            record.release();
        } catch (IllegalArgumentException | UnsupportedOperationException error) {
            Log.w(TAG, "Capture format not supported: " + mask, error);
        }
        return null;
    }

    private void stopCapture(String reason) {
        status = reason;
        releaseProjection();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private void releaseProjection() {
        running = false;
        active = false;
        low = mid = high = 0;
        if (projection != null) {
            projection.unregisterCallback(projectionCallback);
            projection.stop();
            projection = null;
        }
    }

    @Override public void onDestroy() {
        if (running) status = "Эффект остановлен.";
        releaseProjection();
        super.onDestroy();
    }
}
