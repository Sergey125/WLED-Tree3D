"""Play spatial effects from a reconstructed WLED map."""

import argparse
import json
import time
from pathlib import Path

import numpy as np

from wled import DEFAULT_HOST, WLED

EFFECTS = ('spiral', 'wave', 'snow', 'aurora', 'blue-green', 'marquee', 'red-stripe',
           'color-stripes', 'color-stripes-gradient', 'coverage', 'year-2027')
STRIPE_COLORS = np.array([
    [255, 0, 0],
    [255, 140, 0],
    [255, 230, 0],
    [0, 255, 0],
    [0, 60, 255],
    [170, 0, 255],
])
MARQUEE_ROWS = (
    ' #   ##  ## ',
    '##     #   #',
    ' #    #   ##',
    ' #   #     #',
    '###  ### ## ',
)
MARQUEE_CELLS = np.argwhere(np.array([list(row) for row in MARQUEE_ROWS]) == '#') + 0.5
YEAR_GLYPHS = {
    '2': ('###', '..#', '###', '#..', '###'),
    '0': ('###', '#.#', '#.#', '#.#', '###'),
    '7': ('###', '..#', '.#.', '.#.', '.#.'),
}
YEAR_BITMAP = np.array([[list(row) for row in YEAR_GLYPHS[digit]] for digit in '2027']) == '#'


def year_2027(xyz):
    x, y, z = xyz.T
    digits, rows, columns = YEAR_BITMAP.shape
    pitch = columns + 1.4
    circumference = digits * pitch
    # Center the first digit in the first captured view, then read around the tree.
    turn = (np.arctan2(x, z) + 2.59) / (2 * np.pi)
    position = (turn * circumference + columns / 2) % circumference
    digit = np.floor(position / pitch).astype(int)
    column = np.floor(position % pitch).astype(int)
    row = np.floor((0.545 - y) / 0.087).astype(int)
    inside = (0 <= row) & (row < rows) & (digit < digits) & (column < columns) & (np.hypot(x, z) >= 0.065)
    lit = np.zeros(len(xyz), dtype=bool)
    lit[inside] = YEAR_BITMAP[digit[inside], row[inside], column[inside]]
    return np.repeat(lit[:, None], 3, axis=1) * 255


def marquee(xy, seconds):
    cell_width, cell_height = 0.046, 0.062
    right_edge = 0.34
    travel = 2 * right_edge + cell_width * len(MARQUEE_ROWS[0])
    left = right_edge - (seconds * 0.21) % travel
    x, y = xy.T
    grid = np.column_stack(((0.66 - y) / cell_height, (x - left) / cell_width))
    distance = np.abs(grid[:, None] - MARQUEE_CELLS).max(axis=2).min(axis=1)
    light = np.clip((0.66 - distance) / 0.16, 0, 1)
    light[np.abs(x) > right_edge] = 0
    return light[:, None] * [255, 227, 168]


def mix(low, high, amount):
    amount = np.clip(amount, 0, 1)[:, None]
    return np.asarray(low) * (1 - amount) + np.asarray(high) * amount


def render(name, xyz, phase, seconds):
    if name == 'coverage':
        return np.full((len(xyz), 3), 255)
    if name == 'year-2027':
        return year_2027(xyz)
    x, y, z = xyz.T
    if name in ('color-stripes', 'color-stripes-gradient'):
        # Positive Z faces the reference camera, where increasing azimuth moves right.
        turn = np.arctan2(x, z) / (2 * np.pi) - seconds / 6
        count = len(STRIPE_COLORS)
        position = turn * count
        if name == 'color-stripes':
            return STRIPE_COLORS[np.floor(position).astype(int) % count]
        # Match the original stripe colors at their centers and blend across the boundaries.
        position -= 0.5
        left = np.floor(position).astype(int)
        fraction = position - left
        blend = fraction * fraction * (3 - 2 * fraction)
        return mix(STRIPE_COLORS[left % count], STRIPE_COLORS[(left + 1) % count], blend)
    if name == 'red-stripe':
        angle = np.arctan2(x, z) - seconds * (2 * np.pi / 6)
        distance = np.abs((angle + np.pi) % (2 * np.pi) - np.pi)
        red = np.clip((np.deg2rad(28) - distance) / np.deg2rad(9), 0, 1)
        return mix([255, 255, 255], [255, 0, 0], red)
    if name == 'blue-green':
        # Positive Z faces the reference camera. Increasing this angle moves right at the front.
        angle = np.arctan2(x, z) - seconds * (2 * np.pi / 5)
        green = 0.5 + 0.5 * np.cos(angle)
        return mix([0, 0, 255], [0, 255, 0], green)
    theta = np.arctan2(z, x)
    if name == 'spiral':
        angle = theta + y * np.pi * 5 - seconds * 2.8
        light = (0.5 + 0.5 * np.cos(angle)) ** 5
        return mix([4, 25, 16], [255, 170, 45], light)
    if name == 'wave':
        height = (seconds * 0.34) % 1.35 - 0.18
        band = np.exp(-((y - height) / 0.09) ** 2)
        return mix([6, 9, 36], [70, 235, 255], band)
    if name == 'snow':
        sheet = (y + 0.22 * np.sin(theta * 3) + seconds * 0.38) % 0.64
        flakes = np.exp(-((sheet - 0.32 - 0.36 * (phase - 0.5)) / 0.034) ** 2)
        sparkle = (0.5 + 0.5 * np.sin(seconds * 3 + phase * 54)) ** 2
        return mix([3, 10, 25], [205, 230, 255], flakes * sparkle)
    swirl = np.sin(x * 13 + z * 7 - seconds * 1.8 + np.sin(y * 8 + seconds))
    hue = 0.5 + 0.5 * np.sin(theta + y * 4 - seconds)
    colors = mix([20, 230, 126], [154, 43, 255], hue)
    return colors * (0.13 + 0.87 * (0.5 + 0.5 * swirl) ** 3)[:, None]


def read_map(path):
    data = json.loads(path.read_text())
    if data['version'] != 1 or data['units'] != 'tree_height':
        raise ValueError('Неподдерживаемый формат карты.')
    count = data['count']
    ids = np.array([point['index'] for point in data['points']])
    xyz = np.array([point['xyz'] for point in data['points']], dtype=float)
    if (type(count) is not int or count < 1 or not len(ids) or ids.dtype.kind not in 'iu'
            or ids.min() < 0 or ids.max() >= count or len(set(ids)) != len(ids)
            or xyz.shape != (len(ids), 3) or not np.isfinite(xyz).all()):
        raise ValueError('Повреждённые индексы или координаты в карте.')
    return count, ids, xyz


def read_front_view(path):
    if path is None:
        path = next(iter(sorted(Path('captures').glob('view-*.json'))), None)
    if path is None:
        raise ValueError('Для бегущей строки нужен фронтальный ракурс из captures/.')
    data = json.loads(path.read_text())
    count = data['count']
    indices = np.array([int(index) for index in data['points']])
    coords = np.array(list(data['points'].values()), dtype=float)
    base = np.array(data['base'])
    up = np.array(data['top']) - base
    height_squared = up @ up
    if (type(count) is not int or count < 1 or not len(indices)
            or indices.min() < 0 or indices.max() >= count or len(set(indices)) != len(indices)
            or coords.shape != (len(indices), 2) or not np.isfinite(coords).all()
            or not np.isfinite(height_squared) or height_squared <= 0):
        raise ValueError('Повреждены координаты фронтального ракурса.')
    right = np.array([-up[1], up[0]])
    return count, indices, (coords - base) @ np.column_stack((right, up)) / height_squared


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('effect', choices=EFFECTS)
    parser.add_argument('--map', type=Path, default=Path('map.json'))
    parser.add_argument('--view', type=Path, help='Фронтальный ракурс для эффекта marquee')
    parser.add_argument('--host', default=DEFAULT_HOST)
    parser.add_argument('--brightness', type=float)
    parser.add_argument('--fps', type=float, default=24.)
    parser.add_argument('--seconds', type=float, default=0., help='0 — до Ctrl+C')
    args = parser.parse_args()
    white_background = args.effect == 'red-stripe'
    if args.brightness is None:
        args.brightness = 0.5 if white_background else 0.35
    if not (0 < args.brightness <= 1 and 1 <= args.fps <= 50 and np.isfinite(args.seconds) and args.seconds >= 0):
        parser.error('Яркость должна быть от 0 до 1, FPS от 1 до 50, длительность от 0 секунд.')
    try:
        is_marquee = args.effect == 'marquee'
        count, indices, points = read_front_view(args.view) if is_marquee else read_map(args.map)
        device = WLED(args.host)
        try:
            if device.count != count:
                raise ValueError(f'В карте {count} LED, контроллер сообщает {device.count}.')
            frame = np.zeros((count, 3), dtype=np.uint8)
            if white_background:
                frame.fill(int(255 * args.brightness))
            if args.effect == 'coverage':
                frame[:, 0] = int(255 * args.brightness)
            phase = np.random.default_rng(42).random(count)[indices]
            print(f'{args.effect} · {len(indices)}/{count} LED · Ctrl+C для остановки', flush=True)
            start = time.monotonic()
            while True:
                now = time.monotonic()
                elapsed = now - start
                if args.seconds and elapsed >= args.seconds:
                    break
                colors = marquee(points, elapsed) if is_marquee else render(args.effect, points, phase, elapsed)
                frame[indices] = np.clip(colors * args.brightness, 0, 255).astype(np.uint8)
                device.send(frame.tobytes())
                time.sleep(max(0., now + 1 / args.fps - time.monotonic()))
        finally:
            device.close()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(1, f'{exc}\n')


if __name__ == '__main__':
    main()
