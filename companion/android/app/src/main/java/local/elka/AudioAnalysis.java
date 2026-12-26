package local.elka;

final class AudioAnalysis {
    static final int RATE = 48000;
    static final int SAMPLES = 2048;
    private static final int[] CUTS = {35, 105, 240, 620, 1600, 4000, 9000};
    private final double[] window = new double[SAMPLES];
    private final double[] real = new double[SAMPLES];
    private final double[] imaginary = new double[SAMPLES];
    private final double[] cos = new double[SAMPLES / 2];
    private final double[] sin = new double[SAMPLES / 2];
    private final int[] reverse = new int[SAMPLES];
    private final double[] bandDb = new double[CUTS.length - 1];
    final float[] bands = new float[CUTS.length - 1];
    float low, mid, high;
    double beatAge = Double.POSITIVE_INFINITY;
    long beatCount;
    double beatStrength, stripeTurns;
    private double bassAverage, lastBass, boost;
    private double referenceDb = Double.NaN;
    private double silenceDuration;

    AudioAnalysis() {
        final int bits = Integer.numberOfTrailingZeros(SAMPLES);
        for (int i = 0; i < SAMPLES; i++) {
            window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (SAMPLES - 1));
            reverse[i] = Integer.reverse(i) >>> (32 - bits);
        }
        for (int i = 0; i < cos.length; i++) {
            cos[i] = Math.cos(2 * Math.PI * i / SAMPLES);
            sin[i] = -Math.sin(2 * Math.PI * i / SAMPLES);
        }
    }

    void update(short[] pcm, int channels, float sensitivity, boolean automatic) {
        for (int i = 0; i < SAMPLES; i++) {
            double sample = pcm[i * channels];
            if (channels == 2) sample = (sample + pcm[i * channels + 1]) * 0.5;
            real[reverse[i]] = sample * window[i] / 32768;
            imaginary[reverse[i]] = 0;
        }
        for (int block = 2; block <= SAMPLES; block *= 2) {
            int half = block / 2;
            for (int start = 0; start < SAMPLES; start += block) {
                for (int i = 0; i < half; i++) {
                    int a = start + i;
                    int b = a + half;
                    int coefficient = i * (SAMPLES / block);
                    double re = real[b] * cos[coefficient] - imaginary[b] * sin[coefficient];
                    double im = real[b] * sin[coefficient] + imaginary[b] * cos[coefficient];
                    real[b] = real[a] - re;
                    imaginary[b] = imaginary[a] - im;
                    real[a] += re;
                    imaginary[a] += im;
                }
            }
        }
        final double dt = (double) SAMPLES / RATE;
        double loudest = -120;
        for (int i = 0; i < bands.length; i++) {
            int first = Math.max(1, (int) Math.ceil((double) CUTS[i] * SAMPLES / RATE));
            int end = (int) Math.ceil((double) CUTS[i + 1] * SAMPLES / RATE);
            double total = 0;
            double peak = 0;
            for (int bin = first; bin < end; bin++) {
                double power = (real[bin] * real[bin] + imaginary[bin] * imaginary[bin]) / (SAMPLES * (double) SAMPLES);
                total += power;
                peak = Math.max(peak, power);
            }
            bandDb[i] = 10 * Math.log10(Math.max(1e-12, 0.75 * total / (end - first) + 0.25 * peak));
            loudest = Math.max(loudest, bandDb[i]);
        }
        boolean signal = loudest > -85;
        double gain = gain(loudest, signal, automatic, dt);
        double bass = 0;
        for (int i = 0; i < bands.length; i++) {
            double level = automatic && (!signal || bandDb[i] < -94) ? 0
                    : clamp((bandDb[i] + gain + 72) * sensitivity / 47);
            double smoothing = 1 - Math.exp(-dt / (level > bands[i] ? 0.045 : 0.20));
            bands[i] += (float) ((level - bands[i]) * smoothing);
            if (i < 2) bass = Math.max(bass, level);
        }
        low = Math.max(bands[0], bands[1]);
        mid = Math.max(bands[2], bands[3]);
        high = Math.max(bands[4], bands[5]);
        double remaining = Math.exp(-dt / 0.24);
        stripeTurns = (stripeTurns + dt / 6 + boost * 0.24 * (1 - remaining)) % 1;
        boost *= remaining;
        beatAge += dt;
        if (bass > 0.18 && bass > bassAverage + 0.075 && bass > lastBass + 0.025 && beatAge > 0.18) {
            beatAge = 0;
            beatCount++;
            beatStrength = bass;
            boost = Math.max(boost, 0.38 + 0.72 * bass);
        }
        lastBass = bass;
        bassAverage += (bass - bassAverage) * (1 - Math.exp(-dt / 0.42));
    }

    private double gain(double loudest, boolean signal, boolean automatic, double dt) {
        if (!automatic) {
            referenceDb = Double.NaN;
            silenceDuration = 0;
            return 0;
        }
        if (!signal) {
            silenceDuration += dt;
            if (silenceDuration >= 1.2) referenceDb = Double.NaN;
            return 0;
        }
        silenceDuration = 0;
        if (Double.isNaN(referenceDb)) referenceDb = loudest;
        else {
            double response = loudest > referenceDb ? 0.32 : 3.2;
            referenceDb += (loudest - referenceDb) * (1 - Math.exp(-dt / response));
        }
        return Math.max(-18, Math.min(24, -37 - referenceDb));
    }

    static double clamp(double value) { return Math.max(0, Math.min(1, value)); }
}
