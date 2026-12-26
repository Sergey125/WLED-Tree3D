package local.elka;

import static local.elka.AudioAnalysis.clamp;

final class LedVisuals {
    enum Mode {
        RINGS("Басовые кольца"), SPECTRUM("Полосы по частотам"), SPARKS("Искры на высоких"),
        WAVES("Волновой эквалайзер"), STRIPES("Полосы в такт"),
        BLUE_FLARES("Синие всполохи"), RED_RAIN("Красный дождь"), MUSIC_FIRE("Огонь в такт"),
        SCISSORS("Световые ножницы"), FIREFLIES("Светлячки навстречу"), ECLIPSE("Плавающее затмение"),
        CRYSTAL("Дышащий кристалл"), RESONANCE("Резонансная скульптура"), FROST("Иней по веткам"),
        CLOUDS("Цветные облака"), HOURGLASS("Зеркальные песочные часы"), MOON_COMET("Луна и комета"),
        IMPRINT("Световой оттиск");
        final String label;
        Mode(String label) { this.label = label; }
    }

    private static final int[][] SPECTRUM = {
            {255,35,80}, {255,133,16}, {230,225,28}, {12,229,131}, {29,162,255}, {164,52,255}
    };
    private static final int[][] STRIPES = {
            {255,0,0}, {255,140,0}, {255,230,0}, {0,255,0}, {0,60,255}, {170,0,255}
    };
    private static final int[][] WAVES = {{255,36,68}, {26,244,134}, {67,117,255}};
    private static final int[] BACKGROUND = {15,10,30};
    private static final double[] WAVE_HEIGHTS = {0.30, 0.47, 0.64};
    private static final double TURN = 2 * Math.PI;

    static final class Point {
        final int index, sector;
        final double x, y, z, radius, turn, bandPosition;
        final boolean linear;

        Point(int index, double x, double y, double z) {
            this.index = index;
            this.x = x;
            this.y = y;
            this.z = z;
            radius = Math.hypot(x, z);
            turn = Math.atan2(x, z) / TURN;
            sector = Math.min(SPECTRUM.length - 1, (int) Math.floor((turn + 0.5) * SPECTRUM.length));
            bandPosition = y;
            linear = false;
        }

        Point(int index, int count) {
            this.index = index;
            y = (index + 0.5) / count;
            x = y - 0.5;
            z = 0;
            radius = Math.abs(x);
            turn = y;
            double band = y * SPECTRUM.length;
            sector = (int) band;
            bandPosition = band - sector;
            linear = true;
        }
    }

    static Point[] line(int count) {
        Point[] points = new Point[count];
        for (int i = 0; i < count; i++) points[i] = new Point(i, count);
        return points;
    }

    static void render(Mode mode, Point[] points, AudioAnalysis audio, double time, float brightness, byte[] frame) {
        if (mode == Mode.BLUE_FLARES) {
            BlueFlares.render(points, audio, time, brightness, frame);
            return;
        }
        if (mode == Mode.RED_RAIN) {
            RedRain.render(points, audio, time, brightness, frame);
            return;
        }
        if (mode == Mode.MUSIC_FIRE) {
            MusicFire.render(points, audio, time, brightness, frame);
            return;
        }
        double ringHeight = 0.08 + 1.4 * audio.beatAge;
        double ringStrength = audio.beatStrength * clamp(1 - audio.beatAge / 0.8);
        double[] rgb = new double[3];
        for (Point point : points) {
            switch (mode) {
                case STRIPES:
                    stripes(point, audio, rgb);
                    break;
                case WAVES:
                    waves(point, audio, time, rgb);
                    break;
                case SPECTRUM:
                    float band = audio.bands[point.sector];
                    double height = 0.08 + 0.91 * band;
                    double bar = clamp((height - point.bandPosition) / 0.12 + 0.24) * Math.sqrt(band);
                    set(rgb, SPECTRUM[point.sector][0], SPECTRUM[point.sector][1], SPECTRUM[point.sector][2], bar);
                    break;
                case SPARKS:
                    double sample = Math.sin(point.index * 127.1 + Math.floor(time * 10) * 311.7) * 43758.5453;
                    double sparks = sample - Math.floor(sample) < 0.45 * audio.high ? audio.high : 0;
                    double glow = Math.max(sparks, Math.max(0.22 * audio.low, 0.15 * audio.mid));
                    if (sparks > 0) set(rgb, 255, 226, 172, glow);
                    else set(rgb, 139, 34, 255, glow);
                    break;
                case RINGS:
                    double difference = (point.y - ringHeight) / 0.093;
                    double ring = ringStrength * Math.exp(-difference * difference);
                    double ambient = (0.25 * audio.low + 0.32 * audio.mid) * (0.78 + 0.22 * Math.cos(point.turn * TURN - time));
                    double warm = clamp(ring * 1.4);
                    set(rgb, 20 + 235 * warm, 145 + 50 * warm, 255 - 190 * warm, Math.max(ambient, ring));
                    break;
            }
            for (int channel = 0; channel < 3; channel++) {
                frame[point.index * 3 + channel] = (byte) Math.round(rgb[channel] * brightness);
            }
        }
    }

    private static void stripes(Point point, AudioAnalysis audio, double[] rgb) {
        double position = (point.turn - audio.stripeTurns) * STRIPES.length - 0.5;
        int left = (int) Math.floor(position);
        double fraction = clamp((position - left - 0.31) / 0.38);
        double blend = fraction * fraction * (3 - 2 * fraction);
        int[] a = STRIPES[Math.floorMod(left, STRIPES.length)];
        int[] b = STRIPES[Math.floorMod(left + 1, STRIPES.length)];
        double accent = 0.78 + 0.22 * audio.beatStrength * Math.exp(-audio.beatAge / 0.16);
        for (int c = 0; c < 3; c++) rgb[c] = (a[c] + (b[c] - a[c]) * blend) * accent;
    }

    private static void waves(Point point, AudioAnalysis audio, double time, double[] rgb) {
        double phase = TURN * point.turn * (point.linear ? 1 : 3) - 1.2 * time;
        for (int c = 0; c < 3; c++) rgb[c] = BACKGROUND[c];
        for (int band = 0; band < WAVES.length; band++) {
            double level = band == 0 ? audio.low : band == 1 ? audio.mid : audio.high;
            double swell = Math.sin(phase + band * 0.70);
            double crest = WAVE_HEIGHTS[band] + level * 0.18 + (0.11 + 0.10 * level) * swell;
            double difference = point.y - crest;
            double shape = point.linear ? Math.pow((1 + swell) / 2, 2) : Math.exp(-difference * difference / 0.012);
            double light = shape * Math.sqrt(level);
            for (int c = 0; c < 3; c++) rgb[c] += (255 - rgb[c]) * WAVES[band][c] / 255 * light;
        }
    }

    private static void set(double[] rgb, double red, double green, double blue, double intensity) {
        rgb[0] = red * intensity;
        rgb[1] = green * intensity;
        rgb[2] = blue * intensity;
    }
}
