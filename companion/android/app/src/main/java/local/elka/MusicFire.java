package local.elka;

import static local.elka.AudioAnalysis.clamp;

final class MusicFire {
    private static final double TURN = 2 * Math.PI;

    static void render(LedVisuals.Point[] points, AudioAnalysis audio, double time, float brightness, byte[] frame) {
        double bass = clamp(audio.low);
        double middle = clamp(audio.mid);
        double treble = clamp(audio.high);
        double volume = 0.65 * Math.max(bass, Math.max(middle, treble)) + 0.35 * (bass + middle + treble) / 3;
        double beat = clamp(audio.beatStrength) * Math.exp(-Math.max(0, audio.beatAge) / 0.29);
        double height = 0.12 + 0.97 * Math.pow(volume, 0.78);
        double fuel = clamp(0.035 + 1.05 * Math.sqrt(volume));
        // Both harmonics travel up, and the beat-driven phase speeds them up without a jump.
        double phase = TURN * (0.85 * time + audio.stripeTurns);

        for (LedVisuals.Point point : points) {
            double y = clamp(point.y);
            double angle = point.linear ? 0 : TURN * point.turn;
            double tongue = 0.55 + 0.25 * Math.sin(3 * angle - 5 * y + phase)
                                 + 0.20 * Math.sin(7 * angle + 8 * y - 2 * phase);
            double top = height * (0.80 + 0.28 * tongue);
            double edge = clamp(0.5 + (top - y) / 0.16);
            double body = 0.5 + 0.5 * Math.sin(12 * y + 2 * angle - phase);
            double detail = 0.5 + 0.5 * Math.sin(23 * y + 5 * angle - 2 * phase + 0.8);
            double heat = fuel * edge * (0.43 + 0.39 * body + 0.18 * detail);
            double gold = clamp(bass * (0.68 + 0.25 * body) + 0.27 * beat + 0.08 * (1 - y));

            int offset = point.index * 3;
            double intensity = brightness * heat;
            frame[offset] = (byte) Math.round((231 + 24 * gold) * intensity);
            frame[offset + 1] = (byte) Math.round((13 + 216 * gold) * intensity);
            frame[offset + 2] = (byte) Math.round(12 * gold * intensity);
        }
    }

    private MusicFire() {}
}
