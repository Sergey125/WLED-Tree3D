package local.elka;

import java.util.Arrays;
import java.util.EnumSet;

import static local.elka.AudioAnalysis.clamp;
import static local.elka.SpatialPaths.squared;

final class SpatialEffects {
    private static final double TURN = 2 * Math.PI;
    private static final int NAVY = 0x070b19;
    private static final int AMBER = 0xffa52f;
    private static final int TEAL = 0x1de4dd;
    private static final int PURPLE = 0xe63aff;
    private static final int ICE = 0x609cff;
    private static final int WHITE = 0xfff6df;
    private static final EnumSet<LedVisuals.Mode> MODES = EnumSet.of(LedVisuals.Mode.SCISSORS,
            LedVisuals.Mode.FIREFLIES, LedVisuals.Mode.ECLIPSE, LedVisuals.Mode.CRYSTAL, LedVisuals.Mode.RESONANCE,
            LedVisuals.Mode.FROST, LedVisuals.Mode.CLOUDS, LedVisuals.Mode.HOURGLASS, LedVisuals.Mode.MOON_COMET,
            LedVisuals.Mode.IMPRINT);

    private final LedVisuals.Point[] tree, line;
    private final double[] rgb = new double[3];
    private final SpatialPaths.Position[] flyA = new SpatialPaths.Position[6];
    private final SpatialPaths.Position[] flyB = new SpatialPaths.Position[6];
    private final double[] projection;
    private final double[] imprint;
    private SpatialPaths paths;
    private SpatialPaths.Route route;
    private double[] freezeTime;
    private long imprintBeat = -1;
    private LedVisuals.Mode previousMode;

    SpatialEffects(LedVisuals.Point[] tree, LedVisuals.Point[] line) {
        this.tree = tree;
        this.line = line;
        for (int i = 0; i < flyA.length; i++) {
            flyA[i] = new SpatialPaths.Position();
            flyB[i] = new SpatialPaths.Position();
        }
        projection = line == null ? null : new double[line.length * 3];
        imprint = line == null ? null : new double[line.length * 3];
    }

    boolean render(LedVisuals.Mode mode, AudioAnalysis audio, double time, float brightness, byte[] treeFrame, byte[] stripFrame) {
        if (mode != previousMode) {
            if (mode == LedVisuals.Mode.IMPRINT) imprintBeat = -1;
            previousMode = mode;
        }
        if (!MODES.contains(mode)) return false;
        if (mode == LedVisuals.Mode.IMPRINT) {
            imprint(audio, time, brightness, treeFrame, stripFrame);
            return true;
        }
        double flyPhase = time / 11 + audio.stripeTurns;
        if (mode == LedVisuals.Mode.FIREFLIES) {
            if (route == null) route = paths().aroundBranches();
            for (int i = 0; i < flyA.length; i++) {
                route.sample(flyPhase - 0.016 * i, flyA[i]);
                route.sample(0.5 - flyPhase + 0.016 * i, flyB[i]);
            }
        }
        if (mode == LedVisuals.Mode.FROST && freezeTime == null) freezeTime = paths().frostArrival();
        renderSurface(mode, tree, treeFrame, audio, time, flyPhase, brightness);
        if (line != null && stripFrame != null) renderSurface(mode, line, stripFrame, audio, time, flyPhase, brightness);
        return true;
    }

    private SpatialPaths paths() {
        if (paths == null) paths = new SpatialPaths(tree);
        return paths;
    }

    private void renderSurface(LedVisuals.Mode mode, LedVisuals.Point[] points, byte[] frame,
                               AudioAnalysis audio, double time, double flyPhase, float brightness) {
        double beat = audio.beatStrength * Math.exp(-audio.beatAge / 0.24);
        for (int i = 0; i < points.length; i++) {
            LedVisuals.Point p = points[i];
            base(NAVY, rgb);
            switch (mode) {
                case SCISSORS: scissors(p, time, beat, rgb); break;
                case FIREFLIES: fireflies(p, flyPhase, rgb); break;
                case ECLIPSE: eclipse(p, time, rgb); break;
                case CRYSTAL: crystal(p, time, beat, rgb); break;
                case RESONANCE: resonance(p, audio, rgb); break;
                case FROST: frost(p, i, audio, time, rgb); break;
                case CLOUDS: clouds(p, audio, time, rgb); break;
                case HOURGLASS: hourglass(p, audio, time, rgb); break;
                case MOON_COMET: moonComet(p, time, beat, rgb); break;
                default: throw new AssertionError(mode);
            }
            write(rgb, p.index, brightness, frame);
        }
    }

    private static void scissors(LedVisuals.Point p, double time, double beat, double[] rgb) {
        double sweep = 0.20 * Math.sin(0.72 * time) * (1 - 0.65 * beat);
        double alternate = 0.17 * Math.sin(0.72 * time + 1.65) * (1 - 0.65 * beat);
        double slant = 0.60 + 0.20 * Math.cos(0.34 * time);
        double a, b;
        if (p.linear) {
            a = p.x - sweep - 0.11;
            b = p.x - alternate + 0.11;
        } else {
            a = (p.y - 0.50 - slant * p.x + 0.38 * p.z - sweep) / 1.28;
            b = (p.y - 0.50 + slant * p.z + 0.20 * p.x - alternate) / 1.28;
        }
        double cyan = gaussian(a * a, 0.068);
        double magenta = gaussian(b * b, 0.068);
        add(TEAL, cyan, rgb);
        add(PURPLE, magenta, rgb);
        add(WHITE, Math.min(cyan, magenta), rgb);
    }

    private void fireflies(LedVisuals.Point p, double phase, double[] rgb) {
        double a = 0, b = 0, collision;
        if (p.linear) {
            for (int i = 0; i < flyA.length; i++) {
                double decay = Math.exp(-0.43 * i);
                double da = p.y - triangle(phase - 0.016 * i);
                double db = p.y - triangle(0.5 - phase + 0.016 * i);
                a = Math.max(a, decay * gaussian(da * da, 0.071));
                b = Math.max(b, decay * gaussian(db * db, 0.071));
            }
            double separation = triangle(phase) - triangle(0.5 - phase);
            collision = gaussian(separation * separation, 0.08);
        } else {
            for (int i = 0; i < flyA.length; i++) {
                double decay = Math.exp(-0.43 * i);
                a = Math.max(a, decay * gaussian(flyA[i].distanceSquared(p.x, p.y, p.z), 0.073));
                b = Math.max(b, decay * gaussian(flyB[i].distanceSquared(p.x, p.y, p.z), 0.073));
            }
            collision = gaussian(flyA[0].distanceSquared(flyB[0].x, flyB[0].y, flyB[0].z), 0.065);
        }
        boolean exchanged = wrap(phase + 0.25) >= 0.5;
        add(exchanged ? TEAL : AMBER, a, rgb);
        add(exchanged ? AMBER : TEAL, b, rgb);
        add(WHITE, collision * Math.min(a, b), rgb);
    }

    private static void eclipse(LedVisuals.Point p, double time, double[] rgb) {
        double bx = 0.32 * Math.sin(0.64 * time);
        if (p.linear) {
            double outside = smooth((Math.abs(p.x - bx) - 0.113) / 0.090);
            tint(0x101b5d, 0xffbe67, outside, rgb);
            return;
        }
        double by = 0.49 + 0.18 * Math.sin(0.47 * time + 1);
        double bz = 0.22 * Math.cos(0.59 * time);
        double lx = 0.87 - p.x, ly = 0.81 - p.y, lz = 0.49 - p.z;
        double vx = bx - p.x, vy = by - p.y, vz = bz - p.z;
        double at = clamp((vx * lx + vy * ly + vz * lz) / Math.max(0.0001, squared(lx, ly, lz)));
        double distance = Math.sqrt(squared(vx - at * lx, vy - at * ly, vz - at * lz));
        double outside = smooth((distance - 0.145) / 0.09);
        tint(0x101b5d, 0xffbc62, outside * (0.72 + 0.28 * clamp(p.x + 0.50)), rgb);
    }

    private static void crystal(LedVisuals.Point p, double time, double beat, double[] rgb) {
        double y = p.linear ? 0.09 : p.y - 0.52;
        double turn = 0.62 * time;
        double x = p.x * Math.cos(turn) - p.z * Math.sin(turn);
        double z = p.x * Math.sin(turn) + p.z * Math.cos(turn);
        double tilt = 0.37 * Math.sin(0.75 * time);
        double u = x * Math.cos(tilt) - y * Math.sin(tilt);
        double v = x * Math.sin(tilt) + y * Math.cos(tilt);
        double round = Math.sqrt(squared(u, 0.78 * v, z));
        double facets = (Math.abs(u) + 0.78 * Math.abs(v) + Math.abs(z)) * 0.78;
        double shape = round + (facets - round) * (0.5 + 0.5 * Math.sin(0.84 * time));
        double edge = shape - (0.29 + 0.032 * Math.sin(1.05 * time) - 0.073 * beat);
        double intensity = gaussian(edge * edge, 0.059);
        add(TEAL, intensity * (1 - beat), rgb);
        add(AMBER, intensity * beat, rgb);
    }

    private static void resonance(LedVisuals.Point p, AudioAnalysis sound, double[] rgb) {
        double position = sound.beatCount == 0 ? 0 : sound.beatCount - 1 + smooth(sound.beatAge / 0.36);
        double angle = (position % 4) * Math.PI / 2;
        double x = p.x * Math.cos(angle) - p.z * Math.sin(angle);
        double z = p.x * Math.sin(angle) + p.z * Math.cos(angle);
        double frontBack, diagonal, tips;
        if (p.linear) {
            frontBack = gaussian((p.y - 0.16) * (p.y - 0.16), 0.10);
            diagonal = gaussian((p.y - 0.50) * (p.y - 0.50), 0.10);
            tips = gaussian((p.y - 0.84) * (p.y - 0.84), 0.10);
        } else {
            frontBack = smooth((Math.abs(z) - 0.11) / 0.15) * (1 - 0.30 * Math.abs(p.y - 0.5));
            double d1 = squared(x - 0.19, p.y - 0.33, z + 0.02);
            double d2 = squared(x + 0.19, p.y - 0.67, z - 0.02);
            diagonal = gaussian(Math.min(d1, d2), 0.16);
            double rim = Math.max(0.055, 0.31 * (1 - 0.63 * p.y));
            tips = smooth((p.radius - rim) / 0.075);
        }
        add(0xfd3554, frontBack * sound.low, rgb);
        add(TEAL, diagonal * sound.mid, rgb);
        add(0xaf6bff, tips * sound.high, rgb);
    }

    private void frost(LedVisuals.Point p, int i, AudioAnalysis sound, double time, double[] rgb) {
        double pulses = sound.beatCount == 0 ? 0 : sound.beatCount - 1 + smooth(sound.beatAge / 0.27);
        double growth = wrap(time * 0.05 + pulses * 0.07);
        double arrival = p.linear ? 1.7 * Math.abs(p.x) : freezeTime[i];
        double distance = growth - arrival;
        double reveal = smooth((distance + 0.035) / 0.095);
        double fade = 1 - smooth((growth - 0.86) / 0.14);
        add(ICE, reveal * fade * 0.52, rgb);
        add(WHITE, gaussian(distance * distance, 0.046) * fade * 0.77, rgb);
    }

    private static void clouds(LedVisuals.Point p, AudioAnalysis sound, double time, double[] rgb) {
        double phase = TURN * time / 7.5 + 0.43 * Math.sin(TURN * sound.stripeTurns);
        double span = 0.34 * Math.cos(phase);
        double sway = 0.12 * Math.sin(phase);
        double a, b;
        if (p.linear) {
            a = (p.x - span) * (p.x - span);
            b = (p.x + span) * (p.x + span);
        } else {
            a = squared(p.x - sway, p.y - 0.54 - sway * 0.35, p.z - span);
            b = squared(p.x + sway, p.y - 0.48 + sway * 0.35, p.z + span);
        }
        double width = 0.167 + 0.025 * sound.high;
        double cyan = gaussian(a, width), gold = gaussian(b, width);
        add(TEAL, cyan * 0.87, rgb);
        add(AMBER, gold * 0.87, rgb);
        add(WHITE, Math.min(cyan, gold) * 0.82, rgb);
    }

    private static void hourglass(LedVisuals.Point p, AudioAnalysis sound, double time, double[] rgb) {
        double frontFlip = reflectionPhase(sound.beatCount, sound.beatAge);
        double backFlip = reflectionPhase(sound.beatCount, sound.beatAge - 0.16);
        double topBottom = Math.abs(p.y - 0.50);
        double width = 0.030 + 0.67 * topBottom;
        double face = 1 - smooth((topBottom - 0.29) / 0.06);
        double front, back;
        if (p.linear) {
            front = face * smooth((p.y - 0.39) / 0.19);
            back = face * smooth((0.61 - p.y) / 0.19);
        } else {
            double frontShape = 1 - smooth((Math.abs(p.x - 0.14 * (p.y - 0.5)) - width) / 0.045);
            double backShape = 1 - smooth((Math.abs(p.x + 0.14 * (p.y - 0.5)) - width) / 0.045);
            front = face * frontShape * smooth((p.z + 0.015) / 0.11);
            back = face * backShape * smooth((-p.z + 0.015) / 0.11);
        }
        double echo = 0.70 + 0.30 * Math.sin(1.8 * (time - 0.22));
        add(AMBER, front * (1 - frontFlip) + back * echo * backFlip, rgb);
        add(ICE, back * echo * (1 - backFlip) + front * frontFlip, rgb);
    }

    private static double reflectionPhase(long beatCount, double elapsed) {
        if (beatCount == 0) return 0;
        double progress = smooth(elapsed / 0.22);
        return (beatCount & 1) == 1 ? progress : 1 - progress;
    }

    private static void moonComet(LedVisuals.Point p, double time, double beat, double[] rgb) {
        double moon, comet;
        if (p.linear) {
            moon = gaussian((p.y - 0.25) * (p.y - 0.25), 0.13);
            comet = gaussian((p.y - 0.74) * (p.y - 0.74), 0.12);
        } else {
            double y = p.y - 0.54;
            double outer = Math.hypot(p.x + 0.04, y);
            double inner = Math.hypot(p.x - 0.055, y - 0.034);
            moon = (1 - smooth((outer - 0.234) / 0.050)) * smooth((inner - 0.120) / 0.058)
                    * smooth((p.z + 0.011) / 0.091);
            double z = p.z + 0.14;
            double tailPosition = clamp(z / 0.39);
            double tailY = 0.65 - 0.41 * tailPosition + 0.13 * tailPosition * tailPosition;
            double tailWidth = 0.076 - 0.035 * tailPosition;
            double tailDistance = squared(p.y - tailY, Math.max(0, -z), Math.max(0, z - 0.39));
            double tail = gaussian(tailDistance, tailWidth) * (1 - 0.68 * tailPosition);
            double head = gaussian(squared(p.y - 0.65, z, 0), 0.094);
            comet = Math.max(head, tail) * smooth((p.x + 0.011) / 0.091);
        }
        add(AMBER, moon * (0.80 + 0.15 * Math.sin(time) + 0.05 * beat), rgb);
        add(TEAL, comet * (0.82 + 0.18 * beat), rgb);
    }

    private void imprint(AudioAnalysis sound, double time, float brightness, byte[] treeFrame, byte[] stripFrame) {
        boolean holding = sound.beatCount > 0 && sound.beatAge < 0.44;
        if (projection != null) {
            if (imprintBeat < 0) {
                Arrays.fill(projection, 0);
                Arrays.fill(imprint, 0);
            } else if (holding && imprintBeat != sound.beatCount) {
                System.arraycopy(projection, 0, imprint, 0, projection.length);
            }
            Arrays.fill(projection, 0);
        }
        double angle = time * 0.34;
        double sin = Math.sin(angle), cos = Math.cos(angle);
        for (LedVisuals.Point p : tree) {
            double lateral = p.x * cos + p.z * sin;
            double depth = p.z * cos - p.x * sin;
            double low = squared(lateral + 0.10, p.y - 0.30, depth - 0.11);
            double mid = squared(lateral - 0.09, p.y - 0.50, depth + 0.11);
            double high = squared(lateral + 0.03, p.y - 0.72, depth - 0.06);
            base(NAVY, rgb);
            add(AMBER, gaussian(low, 0.15) * (0.35 + 0.65 * envelope(time, 0, sound.low)), rgb);
            add(TEAL, gaussian(mid, 0.15) * (0.28 + 0.72 * envelope(time, 1, sound.mid)), rgb);
            add(PURPLE, gaussian(high, 0.14) * (0.26 + 0.74 * envelope(time, 2, sound.high)), rgb);
            if (projection != null) recordProjection(lateral, depth, p.y, rgb);
            write(rgb, p.index, brightness * (holding ? (float) (0.12 + 0.88 * smooth((sound.beatAge - 0.16) / 0.28)) : 1), treeFrame);
        }
        if (line != null && stripFrame != null) {
            if (holding && imprintBeat < 0) System.arraycopy(projection, 0, imprint, 0, projection.length);
            double[] image = holding ? imprint : projection;
            for (LedVisuals.Point p : line) {
                base(NAVY, rgb);
                for (int channel = 0; channel < 3; channel++) rgb[channel] = Math.max(rgb[channel], image[p.index * 3 + channel]);
                write(rgb, p.index, brightness, stripFrame);
            }
        }
        imprintBeat = sound.beatCount;
    }

    private void recordProjection(double lateral, double depth, double height, double[] color) {
        double position = clamp(0.5 + lateral / 0.68) * (line.length - 1);
        int center = (int) Math.round(position);
        double weight = (0.53 + 0.47 * clamp(0.5 + depth * 1.55)) * (0.65 + 0.35 * clamp(height));
        for (int i = Math.max(0, center - 3); i <= Math.min(line.length - 1, center + 3); i++) {
            double coverage = weight * clamp(1 - Math.abs(i - position) / 4.0);
            for (int channel = 0; channel < 3; channel++) {
                int offset = i * 3 + channel;
                projection[offset] = Math.max(projection[offset], color[channel] * coverage);
            }
        }
    }

    private static double envelope(double time, int delay, double input) {
        return 0.55 * smooth((Math.sin(time * 1.15 - delay * 1.28) + 1) / 2) + 0.45 * input;
    }

    private static double wrap(double value) { return value - Math.floor(value); }
    private static double triangle(double value) { return 1 - Math.abs(2 * wrap(value) - 1); }
    private static double gaussian(double squaredDistance, double width) { return Math.exp(-squaredDistance / (width * width)); }
    private static double smooth(double value) {
        double unit = clamp(value);
        return unit * unit * (3 - 2 * unit);
    }

    private static int channel(int rgb, int c) { return (rgb >>> (16 - 8 * c)) & 255; }
    private static void base(int color, double[] rgb) {
        for (int c = 0; c < 3; c++) rgb[c] = channel(color, c);
    }
    private static void tint(int a, int b, double mix, double[] rgb) {
        for (int c = 0; c < 3; c++) rgb[c] = channel(a, c) * (1 - mix) + channel(b, c) * mix;
    }
    private static void add(int color, double strength, double[] rgb) {
        for (int c = 0; c < 3; c++) rgb[c] += (255 - rgb[c]) * channel(color, c) / 255 * clamp(strength);
    }
    private static void write(double[] rgb, int index, float brightness, byte[] frame) {
        for (int c = 0; c < 3; c++) frame[index * 3 + c] = (byte) Math.round(rgb[c] * brightness);
    }
}
