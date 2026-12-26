"""Reconstruct LED positions from overlapping camera views."""

import argparse
import json
from itertools import combinations
from pathlib import Path

import cv2
import numpy as np
from scipy.optimize import least_squares
from scipy.sparse import lil_matrix
from scipy.spatial.transform import Rotation

MAX_LED_SPACING_CM = 20.0


def load_views(folder):
    paths = sorted(folder.glob('view-*.json'))
    if len(paths) < 2:
        raise ValueError('Нужно минимум два сохранённых ракурса.')
    views = [json.loads(path.read_text()) for path in paths]
    width, height = views[0]['size']
    count = views[0]['count']
    scale = max(width, height)
    center = np.array([width, height]) / 2
    observations = np.full((len(views), count + 2, 2), np.nan)
    for i, view in enumerate(views):
        if view['size'] != [width, height] or view['count'] != count:
            raise ValueError(f'Размер кадра или число LED не совпадает в {paths[i].name}.')
        for key, xy in view['points'].items():
            observations[i, int(key)] = xy
        observations[i, count:] = [view['top'], view['base']]
    return (observations - center) / scale, count, scale, [path.name for path in paths]


def filter_image_observations(observations, count):
    filtered = observations[:, :count].copy()
    for image, (top, base) in zip(filtered, observations[:, count:]):
        up = top - base
        height_squared = up @ up
        if height_squared <= 0:
            continue
        axes = np.column_stack(([-up[1], up[0]], up))
        x, y = ((image - base) @ axes / height_squared).T
        core = np.abs(x[(y > 0.15) & (y < 0.8)])
        if len(core) >= 12:
            # Use a wide band around the measured spread; side reflections do not set its width.
            width = max(0.18, 1.7 * np.quantile(core, 0.7))
            image[(np.abs(x) > width) | (y < -0.08) | (y > 1.08)] = np.nan
    return filtered


def spatial_inliers(points):
    """Reject isolated radial outliers against points at comparable heights."""
    lateral = np.hypot(points[:, 0], points[:, 2])
    height = points[:, 1]
    keep = np.ones(len(points), dtype=bool)
    for i, y in enumerate(height):
        band = lateral[np.abs(height - y) < 0.14]
        if len(band) >= 12:
            low, high = np.quantile(band, (0.25, 0.75))
            keep[i] = lateral[i] <= high + max(0.045, 1.5 * (high - low))
    return keep & (height >= -0.08) & (height <= 1.08)


def wire_inliers(indices, points_cm, views, errors):
    """Find the largest ordered set of positions consistent with the physical strip."""
    scores = np.ones(len(indices), dtype=int)
    # Prefer agreement across cameras, then smaller projection error, when set sizes match.
    confidence = views - errors / 10
    totals = confidence.copy()
    previous = np.full(len(indices), -1, dtype=int)
    for end, point in enumerate(points_cm):
        spacing = np.linalg.norm(points_cm[:end] - point, axis=1)
        budget = MAX_LED_SPACING_CM * (indices[end] - indices[:end])
        compatible = np.flatnonzero(spacing <= budget)
        if len(compatible):
            best = max(compatible, key=lambda i: (scores[i], totals[i]))
            scores[end] += scores[best]
            totals[end] += totals[best]
            previous[end] = best
    current = max(range(len(indices)), key=lambda i: (scores[i], totals[i]))
    keep = np.zeros(len(indices), dtype=bool)
    while current != -1:
        keep[current] = True
        current = previous[current]
    return keep


def project(points, pose, focal, distortion):
    camera = Rotation.from_rotvec(pose[:3]).apply(points) + pose[3:]
    xy = camera[..., :2] / np.maximum(camera[..., 2:3], 1e-6)
    radius2 = np.sum(xy ** 2, axis=-1, keepdims=True)
    return focal * xy * (1 + distortion * radius2), camera[..., 2]


def camera_matrix(focal):
    return np.diag([focal, focal, 1.0])


def undistort(points, focal, distortion):
    return cv2.undistortPoints(np.asarray(points).reshape(-1, 1, 2), camera_matrix(focal),
                               np.array([distortion, 0., 0., 0.])).reshape(-1, 2)


def matrices(poses):
    return {i: np.column_stack((Rotation.from_rotvec(pose[:3]).as_matrix(), pose[3:]))
            for i, pose in poses.items()}


def closest_support(xyz, seen, poses, observations, focal, distortion, tolerance):
    projections = [project(xyz, poses[i], focal, distortion) for i in seen]
    errors = np.array([np.linalg.norm(uv - observations[i], axis=-1)
                       for i, (uv, _) in zip(seen, projections)])
    depths = np.array([depth for _, depth in projections])
    return (errors < tolerance) & (depths > 0), errors


def triangulate(observations, poses, focal, distortion, tolerance=0.006):
    result = np.full((observations.shape[1], 3), np.nan)
    views = sorted(poses)
    if len(views) < 2:
        return result
    projections = matrices(poses)
    centers = {i: -proj[:, :3].T @ proj[:, 3] for i, proj in projections.items()}
    valid = np.isfinite(observations[..., 0])
    candidates = {i: [] for i in range(len(result))}
    for first, second in combinations(views, 2):
        ids = np.flatnonzero(valid[first] & valid[second])
        if not len(ids):
            continue
        xy = [undistort(observations[i, ids], focal, distortion) for i in (first, second)]
        homogeneous = cv2.triangulatePoints(projections[first], projections[second], xy[0].T, xy[1].T).T
        for index, row in zip(ids, homogeneous):
            if abs(row[3]) < 1e-9:
                continue
            xyz = row[:3] / row[3]
            rays = xyz - np.array([centers[first], centers[second]])
            lengths = np.linalg.norm(rays, axis=1)
            if np.min(lengths) < 1e-8:
                continue
            sine = np.linalg.norm(np.cross(rays[0], rays[1])) / np.prod(lengths)
            if sine > 0.035:
                candidates[index].append(xyz)
    for index, points in candidates.items():
        if not points:
            continue
        seen = [i for i in views if valid[i, index]]
        support, errors = closest_support(np.array(points), seen, poses, observations[:, index],
                                           focal, distortion, tolerance)
        votes = support.sum(axis=0)
        loss = np.minimum(errors, tolerance).sum(axis=0)
        best = np.lexsort((loss, -votes))[0]
        if votes[best] >= 2:
            result[index] = points[best]
    return result


def initial_pair(observations, focal, tolerance):
    candidates = []
    intrinsics = camera_matrix(focal)
    for first, second in combinations(range(len(observations)), 2):
        common = np.isfinite(observations[[first, second], :, 0]).all(axis=0)
        if common.sum() < 12:
            continue
        a, b = observations[[first, second]][:, common]
        essential, mask = cv2.findEssentialMat(a, b, intrinsics, method=cv2.RANSAC,
                                                prob=0.999, threshold=tolerance)
        if essential is None or essential.shape != (3, 3):
            continue
        _, rotation, translation, inliers = cv2.recoverPose(essential, a, b, intrinsics, mask=mask)
        # Angle between the rays after compensating for camera rotation.
        ids = inliers.ravel() != 0
        if ids.sum() < 12:
            continue
        rays1 = np.column_stack((a[ids] / focal, np.ones(ids.sum())))
        rays2 = np.column_stack((b[ids] / focal, np.ones(ids.sum()))) @ rotation
        parallax = np.linalg.norm(np.cross(rays1, rays2), axis=1) / (
            np.linalg.norm(rays1, axis=1) * np.linalg.norm(rays2, axis=1))
        median = np.median(parallax)
        if median >= 0.045:
            pose = np.r_[Rotation.from_matrix(rotation).as_rotvec(), translation.ravel()]
            candidates.append((ids.sum() * min(median, 0.30), first, second, pose))
    if not candidates:
        raise ValueError('Не нашёл пару ракурсов с достаточным перекрытием и смещением камеры.')
    _, first, second, pose = max(candidates, key=lambda candidate: candidate[0])
    return {first: np.zeros(6), second: pose}, first, second


def add_camera(observations, poses, xyz, focal, distortion, tolerance):
    best = None
    intrinsics = camera_matrix(focal)
    coefficients = np.array([distortion, 0., 0., 0.])
    for i, view in enumerate(observations):
        if i in poses:
            continue
        has_point = np.isfinite(xyz[:, 0]) & np.isfinite(view[:, 0])
        if has_point.sum() < 8:
            continue
        world = np.ascontiguousarray(xyz[has_point])
        image = np.ascontiguousarray(view[has_point])
        ok, rotation, translation, inliers = cv2.solvePnPRansac(
            world, image, intrinsics, coefficients, iterationsCount=600,
            reprojectionError=tolerance, confidence=0.999, flags=cv2.SOLVEPNP_EPNP)
        if not ok or inliers is None or len(inliers) < 8:
            continue
        pose = np.r_[rotation.ravel(), translation.ravel()]
        _, depth = project(world[inliers.ravel()], pose, focal, distortion)
        count = np.count_nonzero(depth > 0)
        if count >= 8 and (best is None or count > best[0]):
            best = count, i, pose
    if best is None:
        return False
    _, i, pose = best
    poses[i] = pose
    return True


def refine(observations, poses, xyz, first, second, focal, distortion, scale):
    camera_ids = [i for i in poses if i != first]
    camera_slots = {i: n for n, i in enumerate(camera_ids)}
    camera_size = 6 * len(camera_ids)
    ids = np.flatnonzero(np.isfinite(xyz[:, 0]))
    points = xyz[ids]
    if len(points) < 12:
        return focal, distortion
    pairs = []
    xy = []
    for i, pose in poses.items():
        images = observations[i, ids]
        predicted, depth = project(points, pose, focal, distortion)
        use = (np.linalg.norm(images - predicted, axis=1) < 0.012) & (depth > 0)
        indices = np.flatnonzero(use)
        pairs.append((i, indices))
        xy.extend(images[use])
    target = np.array(xy)
    initial = np.r_[np.concatenate([poses[i] for i in camera_ids]), points.ravel(), focal, distortion]
    sparsity = lil_matrix((target.size + 1, initial.size), dtype=np.int8)
    cursor = 0
    for i, indices in pairs:
        for j in indices:
            rows = slice(cursor, cursor + 2)
            if i != first:
                slot = camera_slots[i] * 6
                sparsity[rows, slot:slot + 6] = 1
            sparsity[rows, camera_size + 3*j:camera_size + 3*j + 3] = 1
            sparsity[rows, -2:] = 1
            cursor += 2
    baseline = 6 * camera_slots[second] + 3
    sparsity[-1, baseline:baseline + 3] = 1

    def residual(parameters):
        cameras = parameters[:camera_size].reshape(-1, 6)
        points_fit = parameters[camera_size:-2].reshape(-1, 3)
        f, k = parameters[-2:]
        uv = []
        for i, indices in pairs:
            if len(indices):
                pose = poses[first] if i == first else cameras[camera_slots[i]]
                uv.append(project(points_fit[indices], pose, f, k)[0])
        length_error = np.linalg.norm(parameters[baseline:baseline + 3]) - 1
        return np.r_[(np.concatenate(uv) - target).ravel() * scale, length_error * scale]

    lower = np.full(initial.size, -np.inf)
    upper = np.full(initial.size, np.inf)
    lower[-2:] = [0.45, -0.5]
    upper[-2:] = [1.8, 0.5]
    fit = least_squares(residual, initial, jac_sparsity=sparsity.tocsr(), bounds=(lower, upper),
                        loss='soft_l1', f_scale=2, x_scale='jac', max_nfev=100)
    for i, parameters in zip(camera_ids, fit.x[:camera_size].reshape(-1, 6)):
        poses[i] = parameters
    xyz[ids] = fit.x[camera_size:-2].reshape(-1, 3)
    return tuple(fit.x[-2:])


def reconstruct(observations, count, scale, focal, tree_height_cm=None):
    fixed = filter_image_observations(observations, count)
    distortion = 0.
    poses, first, second = initial_pair(fixed, focal, 3 / scale)
    xyz = triangulate(fixed, poses, focal, distortion)
    while True:
        focal, distortion = refine(fixed, poses, xyz, first, second, focal, distortion, scale)
        if not add_camera(fixed, poses, xyz, focal, distortion, 9 / scale):
            break
        xyz = triangulate(fixed, poses, focal, distortion)
    # Add points excluded by the initial camera model and optimize their positions too.
    xyz = triangulate(fixed, poses, focal, distortion, tolerance=6 / scale)
    focal, distortion = refine(fixed, poses, xyz, first, second, focal, distortion, scale)
    valid = np.isfinite(xyz[:, 0])
    indices = np.flatnonzero(valid)
    if len(indices) < 12:
        raise ValueError('Связалось меньше 12 LED. Добавьте ракурс между уже снятыми.')
    cameras = sorted(poses)
    good, errors = closest_support(xyz[valid], cameras, poses, fixed[:, valid], focal, distortion, 5 / scale)
    keep = good.sum(axis=0) >= 2
    points = xyz[indices[keep]]
    if len(points) < 12:
        raise ValueError('Слишком мало LED с точностью до 5 пикселей в двух кадрах.')
    top, base = triangulate(observations[:, count:], poses, focal, distortion, tolerance=0.02)
    if not np.isfinite([top, base]).all() or np.linalg.norm(top - base) < 1e-8:
        raise ValueError('Не удалось совместить верхушку или основание. Отметьте одинаковые точки на двух ракурсах.')
    height = np.linalg.norm(top - base)
    up = (top - base) / height
    camera_right = Rotation.from_rotvec(poses[first][:3]).inv().apply([1., 0., 0.])
    right = camera_right - np.dot(camera_right, up) * up
    if np.linalg.norm(right) < 1e-8:
        raise ValueError('Камера была повёрнута на бок. Переснимите ракурсы в горизонтальной ориентации.')
    right /= np.linalg.norm(right)
    forward = np.cross(right, up)
    axes = np.column_stack((right, up, forward))
    normalized = (points - base) @ axes / height
    selected_good = good[:, keep]
    selected_error = errors[:, keep] * scale
    indices = indices[keep]
    support = selected_good.sum(axis=0)
    point_errors = np.array([np.median(err[use]) for err, use in zip(selected_error.T, selected_good.T)])
    accepted = spatial_inliers(normalized)
    if tree_height_cm is not None and accepted.any():
        # Check the rounded coordinates we will export, so the file obeys the same limit.
        accepted[accepted] = wire_inliers(indices[accepted], normalized[accepted].round(5) * tree_height_cm,
                                         support[accepted], point_errors[accepted])
    if np.count_nonzero(accepted) < 12:
        raise ValueError('После проверки геометрии осталось меньше 12 LED.')
    records = []
    for index, position, views, error in zip(indices[accepted], normalized[accepted], support[accepted],
                                            point_errors[accepted]):
        records.append({'index': int(index), 'xyz': position.round(5).tolist(),
                        'views': int(views), 'error_px': round(float(error), 2)})
    median_error = np.median(selected_error[:, accepted][selected_good[:, accepted]])
    return records, cameras, float(median_error)


def best_reconstruction(observations, count, scale, focal, tree_height_cm):
    if focal is not None or tree_height_cm is None:
        return reconstruct(observations, count, scale, focal if focal is not None else 0.9, tree_height_cm)

    # Different starting intrinsics can converge to different depths at similar pixel errors.
    # Use the known wire length to choose between these camera solutions.
    results = []
    failures = []
    for initial_focal in (0.50, 0.60, 0.75, 0.90, 1.15):
        try:
            results.append(reconstruct(observations, count, scale, initial_focal, tree_height_cm))
        except (ValueError, cv2.error) as exc:
            failures.append(str(exc))
    if not results:
        raise ValueError(failures[0])
    return max(results, key=lambda fit: (len(fit[0]), len(fit[1]), -fit[2]))


def interpolate_missing(points):
    filled = []
    for left, right in zip(points, points[1:]):
        filled.append(left)
        gap = right['index'] - left['index']
        if gap > 1:
            start = np.asarray(left['xyz'])
            delta = np.asarray(right['xyz']) - start
            for step in range(1, gap):
                xyz = (start + delta * (step / gap)).round(8).tolist()
                filled.append({'index': left['index'] + step, 'xyz': xyz, 'views': 0,
                               'error_px': None, 'interpolated': True})
    return filled + points[-1:]


def write_map(output, map_data):
    viewer = Path(__file__).with_name('web') / 'viewer.html'
    json_map = json.dumps(map_data, ensure_ascii=False)
    output.write_text(json.dumps(map_data, ensure_ascii=False, indent=2) + '\n')
    output.with_suffix('.html').write_text(viewer.read_text().replace('__MAP__', json_map.replace('<', '\\u003c')))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', type=Path, default=Path('captures'))
    parser.add_argument('--output', type=Path, default=Path('map.json'))
    parser.add_argument('--focal', type=float,
                        help='Начальное фокусное расстояние в долях ширины кадра')
    parser.add_argument('--tree-height-cm', type=float, help='Высота между отметками для проверки шага LED')
    parser.add_argument('--interpolate-missing', action='store_true',
                        help='Заполнить пропуски между измеренными LED линейной интерполяцией')
    args = parser.parse_args()
    if args.focal is not None and not 0.45 <= args.focal <= 1.8:
        parser.error('--focal должен быть от 0.45 до 1.8')
    if args.output.suffix.lower() != '.json':
        parser.error('--output должен указывать на файл .json')
    if args.tree_height_cm is not None and (not np.isfinite(args.tree_height_cm) or args.tree_height_cm <= 0):
        parser.error('--tree-height-cm должен быть положительным числом')
    try:
        observations, count, scale, names = load_views(args.data)
        records, cameras, error = best_reconstruction(observations, count, scale, args.focal, args.tree_height_cm)
        if args.interpolate_missing:
            records = interpolate_missing(records)
        map_data = {'version': 1, 'units': 'tree_height', 'count': count, 'points': records,
                    'views': [names[i] for i in cameras],
                    'unused_views': [name for i, name in enumerate(names) if i not in cameras],
                    'median_error_px': round(error, 2)}
        if args.tree_height_cm is not None:
            map_data['tree_height_cm'] = args.tree_height_cm
            map_data['max_led_spacing_cm'] = MAX_LED_SPACING_CM
        write_map(args.output, map_data)
    except (ValueError, OSError, cv2.error, IndexError, KeyError) as exc:
        parser.exit(1, f'{exc}\n')
    print(f'{len(records)}/{count} LED · ракурсов {len(cameras)}/{len(names)} · медианная ошибка {error:.1f} px')
    if map_data['unused_views']:
        print('Не удалось связать ракурсы: ' + ', '.join(map_data['unused_views']))
    print(f'{args.output} · {args.output.with_suffix(".html")}')


if __name__ == '__main__':
    main()
