package local.elka;

import static local.elka.AudioAnalysis.clamp;

final class BlueFlares {
    private static final int[] BACKGROUND = {5, 10, 29};
    private static final int[] FLARE_RGB = {128, 211, 226};
    private static final int[] TRAIL_RGB = {71, 93, 182};
    private static final double TRAIL_DELAY = 0.11;

    private BlueFlares() {}

    static void render(LedVisuals.Point[] points, AudioAnalysis audio, double time, float brightness, byte[] frame) {
        double age = audio.beatAge;
        double strength = clamp(0.17 + 0.83 * audio.beatStrength);
        double lead = envelope(age) * strength;
        double trail = envelope(age - TRAIL_DELAY) * strength * 0.68;
        boolean active = lead > 0 || trail > 0;
        double beatTime = active ? time - age : 0;
        double bearing = 2.3 * beatTime + 0.7 * Math.sin(2 * beatTime);
        double head = 0.055 + 1.7 * age;
        double trailHead = head - 1.7 * TRAIL_DELAY;

        for (LedVisuals.Point point : points) {
            double height = point.y;
            double front = 0;
            double behind = 0;
            if (active) {
                front = lead * flareShape(height, head);
                behind = trail * flareShape(height, trailHead);
                if (!point.linear) {
                    double angle = point.turn * 2 * Math.PI;
                    front *= angularLobe(angle - bearing - 0.95 * height);
                    behind *= angularLobe(angle - bearing + 2.45 + 0.60 * height);
                }
            }
            for (int channel = 0; channel < 3; channel++) {
                double color = Math.min(255, BACKGROUND[channel] + front * FLARE_RGB[channel] + behind * TRAIL_RGB[channel]);
                frame[point.index * 3 + channel] = (byte) Math.round(color * brightness);
            }
        }
    }

    private static double envelope(double age) {
        if (age < 0 || age >= 0.76) return 0;
        return (0.72 + 0.28 * clamp(age / 0.045)) * clamp((0.76 - age) / 0.24);
    }

    private static double flareShape(double height, double head) {
        double distance = height - head;
        double width = distance >= 0 ? 0.075 : 0.16;
        double relative = distance / width;
        return Math.exp(-relative * relative);
    }

    private static double angularLobe(double angle) {
        double spread = 0.5 + 0.5 * Math.cos(angle);
        double spreadSquared = spread * spread;
        return 0.14 + 0.86 * spreadSquared * spreadSquared;
    }
}
