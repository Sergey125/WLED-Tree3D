package local.elka;

import static local.elka.AudioAnalysis.clamp;

final class RedRain {
    private static final double MAX_RAIN_AGE = 0.65;

    private RedRain() {}

    static void render(LedVisuals.Point[] points, AudioAnalysis audio, double time, float brightness, byte[] frame) {
        double age = audio.beatAge;
        double strength = clamp(audio.beatStrength);
        boolean showRain = strength > 0 && age >= 0 && age < MAX_RAIN_AGE;
        long beat = showRain ? Math.round((time - age) * 24) : 0;
        double spread = beat * 0.61803398875;
        double fallSpeed = 3.15 + 1.25 * strength;
        int white = Math.round(255 * brightness);

        for (LedVisuals.Point point : points) {
            double tailLength = point.linear ? 0.10 + 0.07 * strength : 0.23 + 0.10 * strength;
            double tipLength = point.linear ? 0.035 : 0.065;
            double red = 0;
            if (showRain) {
                int drops = point.linear ? 3 : 5;
                for (int lane = 0; lane < drops; lane++) {
                    double speed = fallSpeed + 0.13 * lane;
                    double launchDelay = lane * (point.linear ? 0.075 : 0.022);
                    double head = 1.035 - speed * (age - launchDelay);
                    double distance = point.y - head;
                    if (distance < -tipLength || distance > tailLength) continue;

                    double tail = distance < 0 ? clamp(1 + distance / tipLength)
                            : 1 - clamp((distance - 0.035) / (tailLength - 0.035));
                    double width = 1;
                    if (!point.linear) {
                        double delta = point.turn - spread - (double) lane / drops;
                        double around = Math.abs(delta - Math.round(delta));
                        double core = 0.027 - 0.014 * clamp(distance / tailLength);
                        width = 1 - clamp((around - core) / 0.042);
                    }
                    red = Math.max(red, tail * width);
                }
            }
            byte pale = (byte) Math.round(white * (1 - red));
            int offset = point.index * 3;
            frame[offset] = (byte) white;
            frame[offset + 1] = pale;
            frame[offset + 2] = pale;
        }
    }
}
