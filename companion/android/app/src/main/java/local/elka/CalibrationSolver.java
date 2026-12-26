package local.elka;

import org.json.JSONArray;
import org.json.JSONObject;
import org.opencv.calib3d.Calib3d;
import org.opencv.core.CvType;
import org.opencv.core.CvException;
import org.opencv.core.Mat;
import org.opencv.core.MatOfDouble;
import org.opencv.core.MatOfPoint2f;
import org.opencv.core.MatOfPoint3f;
import org.opencv.core.Point;
import org.opencv.core.Point3;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Iterator;
import java.util.List;

final class CalibrationSolver {
    private static final double[] FOCALS = {0.52, 0.63, 0.75, 0.89, 1.05, 1.23};
    private static boolean loaded;

    static final class View {
        final String name;
        final int count, width, height, scale;
        final Point[] points;
        final Point top, base;

        private View(String name, JSONObject json) throws Exception {
            this.name = name;
            count = json.getInt("count");
            width = json.getJSONArray("size").getInt(0);
            height = json.getJSONArray("size").getInt(1);
            scale = Math.max(width, height);
            points = new Point[count];
            top = point(json.getJSONArray("top"));
            base = point(json.getJSONArray("base"));
            double dx = top.x - base.x, dy = top.y - base.y;
            double length = Math.hypot(dx, dy);
            if (length < 0.035) throw new IOException("Отметки верхушки и основания слишком близко.");
            JSONObject raw = json.getJSONObject("points");
            double[] across = new double[count];
            double[] along = new double[count];
            List<Double> central = new ArrayList<>();
            for (Iterator<String> keys = raw.keys(); keys.hasNext();) {
                String key = keys.next();
                int index = Integer.parseInt(key);
                Point p = point(raw.getJSONArray(key));
                points[index] = p;
                double x = p.x - base.x, y = p.y - base.y;
                across[index] = Math.abs((x * dy - y * dx) / (length * length));
                along[index] = (x * dx + y * dy) / (length * length);
                if (along[index] > 0.15 && along[index] < 0.80) central.add(across[index]);
            }
            double cutoff = central.size() >= 12 ? Math.max(0.18, 1.7 * quantile(central, 0.70)) : 0.55;
            for (int i = 0; i < count; i++) {
                if (across[i] > cutoff || along[i] < -0.08 || along[i] > 1.08) points[i] = null;
            }
        }

        static View read(String name, JSONObject json) throws Exception { return new View(name, json); }

        private Point point(JSONArray xy) throws Exception {
            return new Point((xy.getDouble(0) - width * 0.5) / scale, (xy.getDouble(1) - height * 0.5) / scale);
        }
    }

    private static final class Vec {
        final double x, y, z;
        Vec(double x, double y, double z) { this.x = x; this.y = y; this.z = z; }
        Vec plus(Vec a) { return new Vec(x + a.x, y + a.y, z + a.z); }
        Vec minus(Vec a) { return new Vec(x - a.x, y - a.y, z - a.z); }
        Vec times(double k) { return new Vec(x * k, y * k, z * k); }
        double dot(Vec a) { return x * a.x + y * a.y + z * a.z; }
        Vec cross(Vec a) { return new Vec(y * a.z - z * a.y, z * a.x - x * a.z, x * a.y - y * a.x); }
        double norm() { return Math.sqrt(dot(this)); }
        Vec unit() { return times(1 / norm()); }
        Vec rounded() { return new Vec(round(x, 100000), round(y, 100000), round(z, 100000)); }
        JSONArray json() throws org.json.JSONException { return new JSONArray().put(x).put(y).put(z); }
    }

    private static final class Pose {
        final double[] r;
        final Vec t, center;
        Pose(double[] r, Vec t) {
            this.r = r;
            this.t = t;
            center = transpose(t).times(-1);
        }
        static Pose identity() { return new Pose(new double[]{1,0,0, 0,1,0, 0,0,1}, new Vec(0,0,0)); }
        Vec transpose(Vec v) {
            return new Vec(r[0] * v.x + r[3] * v.y + r[6] * v.z,
                    r[1] * v.x + r[4] * v.y + r[7] * v.z, r[2] * v.x + r[5] * v.y + r[8] * v.z);
        }
        Vec ray(Point point, double focal) { return transpose(new Vec(point.x / focal, point.y / focal, 1)).unit(); }
        double error(Vec p, Point observed, double focal) {
            double depth = r[6] * p.x + r[7] * p.y + r[8] * p.z + t.z;
            if (depth <= 0) return Double.POSITIVE_INFINITY;
            double x = (r[0] * p.x + r[1] * p.y + r[2] * p.z + t.x) * focal / depth;
            double y = (r[3] * p.x + r[4] * p.y + r[5] * p.z + t.y) * focal / depth;
            return Math.hypot(x - observed.x, y - observed.y);
        }
    }

    private static final class Pair {
        final int a, b;
        final Point[] first, second;
        Pair(int a, int b, List<Point> p, List<Point> q) {
            this.a = a;
            this.b = b;
            first = p.toArray(new Point[0]);
            second = q.toArray(new Point[0]);
        }
    }

    private static final class Seed {
        final Pair pair;
        final Pose pose;
        final double score;
        Seed(Pair pair, Pose pose, double score) { this.pair = pair; this.pose = pose; this.score = score; }
    }

    private static final class Fit {
        final Vec position;
        final int support;
        final double error, loss;
        Fit(Vec position, int support, double error, double loss) {
            this.position = position;
            this.support = support;
            this.error = error;
            this.loss = loss;
        }
    }

    private static final class Led {
        final int index;
        final Vec position;
        final int views;
        final double error;
        Led(int index, Vec position, int views, double error) {
            this.index = index; this.position = position; this.views = views; this.error = error;
        }
    }

    private static final class Result {
        final List<Led> leds;
        final Pose[] poses;
        final double error;
        Result(List<Led> leds, Pose[] poses) {
            this.leds = leds;
            this.poses = poses;
            List<Double> errors = new ArrayList<>();
            for (Led led : leds) errors.add(led.error);
            error = quantile(errors, 0.5);
        }
        int cameras() { return (int) Arrays.stream(poses).filter(pose -> pose != null).count(); }
    }

    private static synchronized void loadOpenCv() {
        if (!loaded) {
            System.loadLibrary("opencv_java4");
            loaded = true;
        }
    }

    static JSONObject solve(List<View> views, double height, double spacing, boolean interpolate) throws Exception {
        loadOpenCv();
        View first = views.get(0);
        for (View view : views) {
            if (view.count != first.count || view.width != first.width || view.height != first.height) {
                throw new IOException("Все ракурсы должны иметь один размер кадра и число LED.");
            }
        }
        List<Pair> pairs = pairs(views);
        Result best = null;
        for (double focal : FOCALS) {
            Mat camera = camera(focal);
            try {
                List<Seed> seeds = new ArrayList<>();
                for (Pair pair : pairs) {
                    try {
                        Seed seed = seed(pair, camera, focal, first.scale);
                        if (seed != null) seeds.add(seed);
                    } catch (CvException ignored) {
                        // A degenerate pair must not discard the other camera baselines.
                    }
                }
                seeds.sort((a, b) -> Double.compare(b.score, a.score));
                for (int i = 0; i < Math.min(seeds.size(), 3); i++) {
                    try {
                        Result result = reconstruct(views, seeds.get(i), camera, focal, height, spacing);
                        if (result != null && better(result, best)) best = result;
                    } catch (CvException ignored) {
                        // A different seed or focal length can still yield a stable solution.
                    }
                }
            } finally {
                camera.release();
            }
        }
        if (best == null) throw new IOException("Мало согласованных LED. Снимите соседний ракурс с другого места, сохранив часть тех же веток в кадре.");
        return export(views, best, height, spacing, interpolate);
    }

    private static boolean better(Result candidate, Result best) {
        if (best == null) return true;
        int score = candidate.leds.size() + 8 * candidate.cameras();
        int current = best.leds.size() + 8 * best.cameras();
        return score > current || (score == current && candidate.error < best.error);
    }

    private static List<Pair> pairs(List<View> views) {
        List<Pair> result = new ArrayList<>();
        for (int a = 0; a < views.size(); a++) {
            for (int b = a + 1; b < views.size(); b++) {
                Point[] first = views.get(a).points, second = views.get(b).points;
                List<Point> p = new ArrayList<>(), q = new ArrayList<>();
                for (int index = 0; index < first.length; index++) {
                    if (first[index] != null && second[index] != null) {
                        p.add(first[index]);
                        q.add(second[index]);
                    }
                }
                if (p.size() >= 12) result.add(new Pair(a, b, p, q));
            }
        }
        result.sort((a, b) -> Integer.compare(b.first.length, a.first.length));
        return result.subList(0, Math.min(20, result.size()));
    }

    private static Mat camera(double focal) {
        Mat camera = Mat.eye(3, 3, CvType.CV_64F);
        camera.put(0, 0, focal);
        camera.put(1, 1, focal);
        return camera;
    }

    private static Seed seed(Pair pair, Mat camera, double focal, int scale) {
        MatOfPoint2f a = new MatOfPoint2f(pair.first), b = new MatOfPoint2f(pair.second);
        Mat mask = new Mat(), rotation = new Mat(), translation = new Mat(), essential = null;
        try {
            essential = Calib3d.findEssentialMat(a, b, camera, Calib3d.RANSAC, 0.999, 3.2 / scale, 1000, mask);
            if (essential.rows() != 3 || essential.cols() != 3) return null;
            int inliers = Calib3d.recoverPose(essential, a, b, camera, rotation, translation, mask);
            if (inliers < 12) return null;
            Pose p = pose(rotation, translation);
            List<Double> parallax = new ArrayList<>();
            for (int i = 0; i < pair.first.length; i++) {
                if (mask.get(i, 0)[0] == 0) continue;
                Vec aRay = new Vec(pair.first[i].x / focal, pair.first[i].y / focal, 1).unit();
                parallax.add(aRay.cross(p.ray(pair.second[i], focal)).norm());
            }
            double median = quantile(parallax, 0.5);
            return median >= 0.035 ? new Seed(pair, p, inliers * Math.min(median, 0.32)) : null;
        } finally {
            release(a, b, mask, rotation, translation, essential);
        }
    }

    private static Result reconstruct(List<View> views, Seed seed, Mat camera, double focal, double height, double spacing) {
        double tolerance = 5.2 / views.get(0).scale;
        Pose[] poses = new Pose[views.size()];
        poses[seed.pair.a] = Pose.identity();
        poses[seed.pair.b] = seed.pose;
        Fit[] points = fits(views, poses, focal, tolerance * 1.4);
        while (true) {
            Pose addition = null;
            int bestIndex = -1, largest = 0;
            for (int i = 0; i < views.size(); i++) {
                if (poses[i] != null) continue;
                List<Point3> xyz = new ArrayList<>();
                List<Point> pixels = new ArrayList<>();
                View view = views.get(i);
                for (int j = 0; j < points.length; j++) {
                    if (points[j] == null || view.points[j] == null) continue;
                    Vec p = points[j].position;
                    xyz.add(new Point3(p.x, p.y, p.z));
                    pixels.add(view.points[j]);
                }
                if (xyz.size() < 9) continue;
                MatOfPoint3f world = new MatOfPoint3f();
                world.fromList(xyz);
                MatOfPoint2f image = new MatOfPoint2f();
                image.fromList(pixels);
                MatOfDouble distortion = new MatOfDouble();
                Mat vector = new Mat(), translation = new Mat(), inliers = new Mat(), rotation = new Mat();
                try {
                    if (!Calib3d.solvePnPRansac(world, image, camera, distortion, vector, translation, false,
                            650, (float) (tolerance * 1.55), 0.999, inliers, Calib3d.SOLVEPNP_EPNP)) continue;
                    if (inliers.rows() < 9 || inliers.rows() <= largest) continue;
                    Calib3d.Rodrigues(vector, rotation);
                    addition = pose(rotation, translation);
                    bestIndex = i;
                    largest = inliers.rows();
                } finally {
                    release(world, image, distortion, vector, translation, inliers, rotation);
                }
            }
            if (addition == null) break;
            poses[bestIndex] = addition;
            points = fits(views, poses, focal, tolerance * 1.25);
        }
        refinePoses(views, poses, seed, points, camera, focal, tolerance);
        points = fits(views, poses, focal, tolerance);
        Point[] top = new Point[views.size()], base = new Point[views.size()];
        for (int i = 0; i < views.size(); i++) { top[i] = views.get(i).top; base[i] = views.get(i).base; }
        Fit topFit = triangulate(poses, top, focal, 0.02), baseFit = triangulate(poses, base, focal, 0.02);
        if (topFit == null || baseFit == null) return null;
        Vec axis = topFit.position.minus(baseFit.position);
        double length = axis.norm();
        if (!(length > 0.0001)) return null;
        Vec up = axis.unit();
        Pose anchor = poses[0] != null ? poses[0] : poses[seed.pair.a];
        Vec cameraRight = anchor.transpose(new Vec(1, 0, 0));
        Vec right = cameraRight.minus(up.times(cameraRight.dot(up)));
        if (right.norm() < 0.001) return null;
        right = right.unit();
        Vec forward = right.cross(up);
        List<Led> raw = new ArrayList<>();
        for (int i = 0; i < points.length; i++) {
            Fit fit = points[i];
            if (fit == null) continue;
            Vec local = fit.position.minus(baseFit.position).times(1 / length);
            Vec normalized = new Vec(local.dot(right), local.dot(up), local.dot(forward)).rounded();
            if (normalized.y >= -0.08 && normalized.y <= 1.08) {
                raw.add(new Led(i, normalized, fit.support, fit.error * views.get(0).scale));
            }
        }
        List<Led> selected = wire(shape(raw), height, spacing);
        return selected.size() >= 12 ? new Result(selected, poses) : null;
    }

    private static void refinePoses(List<View> views, Pose[] poses, Seed seed, Fit[] points,
                                    Mat camera, double focal, double tolerance) {
        for (int i = 0; i < views.size(); i++) {
            Pose pose = poses[i];
            if (pose == null || i == seed.pair.a || i == seed.pair.b) continue;
            List<Point3> xyz = new ArrayList<>();
            List<Point> pixels = new ArrayList<>();
            for (int j = 0; j < points.length; j++) {
                Point p = views.get(i).points[j];
                if (p == null || points[j] == null || pose.error(points[j].position, p, focal) > tolerance * 1.4) continue;
                Vec q = points[j].position;
                xyz.add(new Point3(q.x, q.y, q.z));
                pixels.add(p);
            }
            if (xyz.size() < 9) continue;
            MatOfPoint3f world = new MatOfPoint3f();
            world.fromList(xyz);
            MatOfPoint2f image = new MatOfPoint2f();
            image.fromList(pixels);
            MatOfDouble distortion = new MatOfDouble();
            Mat matrix = new Mat(3, 3, CvType.CV_64F), vector = new Mat(), t = new Mat(3, 1, CvType.CV_64F);
            try {
                matrix.put(0, 0, pose.r);
                t.put(0, 0, pose.t.x, pose.t.y, pose.t.z);
                Calib3d.Rodrigues(matrix, vector);
                Calib3d.solvePnPRefineLM(world, image, camera, distortion, vector, t);
                Calib3d.Rodrigues(vector, matrix);
                poses[i] = pose(matrix, t);
            } finally {
                release(world, image, distortion, matrix, vector, t);
            }
        }
    }

    private static Pose pose(Mat r, Mat t) {
        double[] matrix = new double[9], translation = new double[3];
        r.get(0, 0, matrix);
        t.get(0, 0, translation);
        return new Pose(matrix, new Vec(translation[0], translation[1], translation[2]));
    }

    private static Fit[] fits(List<View> views, Pose[] poses, double focal, double tolerance) {
        Fit[] fits = new Fit[views.get(0).count];
        Point[] observed = new Point[views.size()];
        for (int i = 0; i < fits.length; i++) {
            for (int j = 0; j < views.size(); j++) observed[j] = views.get(j).points[i];
            fits[i] = triangulate(poses, observed, focal, tolerance);
        }
        return fits;
    }

    private static Fit triangulate(Pose[] poses, Point[] observed, double focal, double tolerance) {
        Vec[] rays = new Vec[poses.length];
        for (int i = 0; i < poses.length; i++) {
            if (poses[i] != null && observed[i] != null) rays[i] = poses[i].ray(observed[i], focal);
        }
        Fit best = null;
        for (int a = 0; a < poses.length; a++) {
            if (rays[a] == null) continue;
            for (int b = a + 1; b < poses.length; b++) {
                if (rays[b] == null) continue;
                Vec p = intersect(poses[a].center, rays[a], poses[b].center, rays[b]);
                if (p == null) continue;
                Fit fit = support(p, poses, observed, focal, tolerance);
                if (fit.support >= 2 && (best == null || fit.support > best.support
                        || (fit.support == best.support && fit.loss < best.loss))) best = fit;
            }
        }
        if (best == null || best.support < 3) return best;
        double[][] equations = new double[3][4];
        for (int i = 0; i < rays.length; i++) {
            if (rays[i] == null || poses[i].error(best.position, observed[i], focal) > tolerance) continue;
            Vec ray = rays[i], center = poses[i].center;
            double[] d = {ray.x, ray.y, ray.z}, c = {center.x, center.y, center.z};
            for (int row = 0; row < 3; row++) {
                for (int col = 0; col < 3; col++) {
                    double value = (row == col ? 1 : 0) - d[row] * d[col];
                    equations[row][col] += value;
                    equations[row][3] += value * c[col];
                }
            }
        }
        Vec solved = linear(equations);
        if (solved == null) return best;
        Fit refined = support(solved, poses, observed, focal, tolerance);
        return refined.support >= best.support && refined.loss <= best.loss * 1.06 ? refined : best;
    }

    private static Fit support(Vec p, Pose[] poses, Point[] observed, double focal, double tolerance) {
        double loss = 0;
        List<Double> good = new ArrayList<>();
        for (int i = 0; i < poses.length; i++) {
            if (poses[i] == null || observed[i] == null) continue;
            double error = poses[i].error(p, observed[i], focal);
            loss += Math.min(error, tolerance);
            if (error <= tolerance) good.add(error);
        }
        return new Fit(p, good.size(), quantile(good, 0.5), loss);
    }

    private static Vec intersect(Vec a, Vec u, Vec b, Vec v) {
        double cosine = u.dot(v);
        double denominator = 1 - cosine * cosine;
        if (denominator < 0.0012) return null;
        Vec offset = a.minus(b);
        double d = u.dot(offset), e = v.dot(offset);
        double first = (cosine * e - d) / denominator;
        double second = (e - cosine * d) / denominator;
        if (first <= 0 || second <= 0) return null;
        return a.plus(u.times(first)).plus(b.plus(v.times(second))).times(0.5);
    }

    private static Vec linear(double[][] a) {
        for (int k = 0; k < 3; k++) {
            int pivot = k;
            for (int i = k + 1; i < 3; i++) if (Math.abs(a[i][k]) > Math.abs(a[pivot][k])) pivot = i;
            if (Math.abs(a[pivot][k]) < 1e-8) return null;
            double[] swap = a[pivot]; a[pivot] = a[k]; a[k] = swap;
            double divisor = a[k][k];
            for (int j = k; j < 4; j++) a[k][j] /= divisor;
            for (int i = 0; i < 3; i++) {
                if (i == k) continue;
                double weight = a[i][k];
                for (int j = k; j < 4; j++) a[i][j] -= weight * a[k][j];
            }
        }
        return new Vec(a[0][3], a[1][3], a[2][3]);
    }

    private static List<Led> shape(List<Led> raw) {
        List<Led> result = new ArrayList<>();
        for (Led led : raw) {
            List<Double> radii = new ArrayList<>();
            for (Led near : raw) {
                if (Math.abs(near.position.y - led.position.y) < 0.14) radii.add(Math.hypot(near.position.x, near.position.z));
            }
            if (radii.size() >= 12) {
                double low = quantile(radii, 0.25), high = quantile(radii, 0.75);
                if (Math.hypot(led.position.x, led.position.z) > high + Math.max(0.045, 1.5 * (high - low))) continue;
            }
            result.add(led);
        }
        return result;
    }

    private static List<Led> wire(List<Led> leds, double height, double spacing) {
        if (leds.isEmpty()) return leds;
        int[] length = new int[leds.size()], prev = new int[leds.size()];
        double[] confidence = new double[leds.size()];
        Arrays.fill(prev, -1);
        int end = 0;
        for (int i = 0; i < leds.size(); i++) {
            Led here = leds.get(i);
            length[i] = 1;
            confidence[i] = here.views - here.error / 10;
            for (int j = 0; j < i; j++) {
                Led before = leds.get(j);
                if (here.position.minus(before.position).norm() * height > spacing * (here.index - before.index)) continue;
                int candidate = length[j] + 1;
                double score = confidence[j] + here.views - here.error / 10;
                if (candidate > length[i] || (candidate == length[i] && score > confidence[i])) {
                    length[i] = candidate;
                    confidence[i] = score;
                    prev[i] = j;
                }
            }
            if (length[i] > length[end] || (length[i] == length[end] && confidence[i] > confidence[end])) end = i;
        }
        List<Led> result = new ArrayList<>();
        for (int current = end; current >= 0; current = prev[current]) result.add(leds.get(current));
        result.sort(Comparator.comparingInt(led -> led.index));
        return result;
    }

    private static JSONObject export(List<View> views, Result best, double height, double spacing, boolean interpolate) throws Exception {
        JSONArray points = new JSONArray(), used = new JSONArray(), unused = new JSONArray();
        Led before = null;
        for (Led led : best.leds) {
            if (before != null && interpolate) {
                int gap = led.index - before.index;
                Vec delta = led.position.minus(before.position);
                for (int j = 1; j < gap; j++) {
                    Vec p = before.position.plus(delta.times(j / (double) gap));
                    points.put(new JSONObject().put("index", before.index + j).put("xyz", p.json())
                            .put("views", 0).put("error_px", JSONObject.NULL).put("interpolated", true));
                }
            }
            points.put(new JSONObject().put("index", led.index).put("xyz", led.position.json())
                    .put("views", led.views).put("error_px", round(led.error, 100)));
            before = led;
        }
        for (int i = 0; i < views.size(); i++) (best.poses[i] == null ? unused : used).put(views.get(i).name);
        return new JSONObject().put("version", 1).put("units", "tree_height").put("count", views.get(0).count)
                .put("points", points).put("views", used).put("unused_views", unused).put("measured", best.leds.size())
                .put("median_error_px", round(best.error, 100)).put("tree_height_cm", height).put("max_led_spacing_cm", spacing)
                .put("interpolate_missing", interpolate);
    }

    private static double quantile(List<Double> values, double fraction) {
        if (values.isEmpty()) return Double.POSITIVE_INFINITY;
        values.sort(Double::compare);
        double position = fraction * (values.size() - 1);
        int low = (int) position, high = (int) Math.ceil(position);
        return values.get(low) + (values.get(high) - values.get(low)) * (position - low);
    }

    private static double round(double value, double precision) { return Math.round(value * precision) / precision; }
    private static void release(Mat... matrices) { for (Mat mat : matrices) if (mat != null) mat.release(); }
}
