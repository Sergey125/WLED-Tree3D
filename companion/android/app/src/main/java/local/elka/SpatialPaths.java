package local.elka;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.PriorityQueue;

final class SpatialPaths {
    private static final int NEIGHBORS = 7;
    private final LedVisuals.Point[] points;
    private final List<List<Edge>> edges;

    private static final class Edge {
        final int index;
        final double length;
        Edge(int index, double length) { this.index = index; this.length = length; }
    }

    static final class Position {
        double x, y, z;

        void set(LedVisuals.Point a, LedVisuals.Point b, double mix) {
            x = a.x + (b.x - a.x) * mix;
            y = a.y + (b.y - a.y) * mix;
            z = a.z + (b.z - a.z) * mix;
        }

        double distanceSquared(double px, double py, double pz) {
            return squared(px - x, py - y, pz - z);
        }
    }

    static final class Route {
        private final LedVisuals.Point[] nodes;
        private final double[] distances;

        Route(LedVisuals.Point[] nodes) {
            this.nodes = nodes;
            distances = new double[nodes.length];
            for (int i = 1; i < nodes.length; i++) distances[i] = distances[i - 1] + distance(nodes[i - 1], nodes[i]);
        }

        void sample(double turn, Position output) {
            double target = (turn - Math.floor(turn)) * distances[distances.length - 1];
            int right = Arrays.binarySearch(distances, target);
            if (right >= 0) {
                output.set(nodes[right], nodes[right], 0);
            } else {
                right = -right - 1;
                double fraction = (target - distances[right - 1]) / (distances[right] - distances[right - 1]);
                output.set(nodes[right - 1], nodes[right], fraction);
            }
        }
    }

    SpatialPaths(LedVisuals.Point[] points) {
        this.points = points;
        edges = new ArrayList<>(points.length);
        for (LedVisuals.Point ignored : points) edges.add(new ArrayList<>());
        for (int a = 0; a < points.length; a++) {
            Edge[] nearest = new Edge[Math.min(NEIGHBORS, points.length - 1)];
            for (int b = 0; b < points.length; b++) {
                if (a == b) continue;
                double length = distance(points[a], points[b]);
                int rank = 0;
                while (rank < nearest.length && nearest[rank] != null && length >= nearest[rank].length) rank++;
                if (rank == nearest.length) continue;
                System.arraycopy(nearest, rank, nearest, rank + 1, nearest.length - rank - 1);
                nearest[rank] = new Edge(b, length);
            }
            for (Edge neighbor : nearest) {
                edges.get(a).add(neighbor);
                edges.get(neighbor.index).add(new Edge(a, neighbor.length));
            }
        }
    }

    Route aroundBranches() {
        int[] waypoints = new int[13];
        for (int i = 0; i < waypoints.length - 1; i++) {
            double angle = 2 * Math.PI * i / (waypoints.length - 1);
            waypoints[i] = nearest(0.23 * Math.sin(angle), 0.51 + 0.16 * Math.sin(2 * angle), 0.23 * Math.cos(angle));
        }
        waypoints[waypoints.length - 1] = waypoints[0];
        List<LedVisuals.Point> route = new ArrayList<>();
        route.add(points[waypoints[0]]);
        int[] previous = new int[points.length];
        for (int i = 1; i < waypoints.length; i++) {
            int start = waypoints[i - 1], end = waypoints[i];
            if (start == end) continue;
            paths(new int[]{start}, end, previous, false);
            List<LedVisuals.Point> segment = new ArrayList<>();
            for (int current = end; current != start && current != -1; current = previous[current]) {
                segment.add(points[current]);
            }
            Collections.reverse(segment);
            route.addAll(segment);
        }
        return new Route(route.toArray(new LedVisuals.Point[0]));
    }

    double[] frostArrival() {
        int[] sources = {nearest(0, 0.25, 0), nearest(0, 0.50, 0), nearest(0, 0.75, 0)};
        double[] distance = paths(sources, -1, new int[points.length], true);
        double longest = 0.001;
        for (double value : distance) if (Double.isFinite(value)) longest = Math.max(longest, value);
        for (int i = 0; i < distance.length; i++) {
            distance[i] = Double.isFinite(distance[i]) ? 0.85 * distance[i] / longest : 0.85;
        }
        return distance;
    }

    private double[] paths(int[] sources, int target, int[] previous, boolean outward) {
        double[] distance = new double[points.length];
        Arrays.fill(distance, Double.POSITIVE_INFINITY);
        Arrays.fill(previous, -1);
        PriorityQueue<Edge> queue = new PriorityQueue<>(Comparator.comparingDouble(edge -> edge.length));
        for (int source : sources) {
            distance[source] = 0;
            queue.add(new Edge(source, 0));
        }
        while (!queue.isEmpty()) {
            Edge next = queue.remove();
            if (next.length > distance[next.index]) continue;
            if (next.index == target) break;
            LedVisuals.Point here = points[next.index];
            for (Edge edge : edges.get(next.index)) {
                LedVisuals.Point there = points[edge.index];
                double cost = edge.length;
                if (outward) cost *= 1 + 3 * Math.abs(there.y - here.y) + (there.radius < here.radius ? 0.7 : 0);
                double total = next.length + cost;
                if (total >= distance[edge.index]) continue;
                distance[edge.index] = total;
                previous[edge.index] = next.index;
                queue.add(new Edge(edge.index, total));
            }
        }
        return distance;
    }

    private int nearest(double x, double y, double z) {
        int best = 0;
        double shortest = Double.POSITIVE_INFINITY;
        for (int i = 0; i < points.length; i++) {
            LedVisuals.Point p = points[i];
            double candidate = squared(p.x - x, p.y - y, p.z - z);
            if (candidate < shortest) {
                best = i;
                shortest = candidate;
            }
        }
        return best;
    }

    private static double distance(LedVisuals.Point a, LedVisuals.Point b) {
        return Math.sqrt(squared(a.x - b.x, a.y - b.y, a.z - b.z));
    }

    static double squared(double x, double y, double z) { return x * x + y * y + z * z; }
}
