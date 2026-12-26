"""Local camera page and bridge from the browser to WLED."""

import argparse
import json
import math
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.error import URLError

from wled import DEFAULT_HOST, WLED

ASSETS = Path(__file__).with_name('web')
MUSIC_STRIP_HOST = '192.168.0.51'


def led_checksum(index):
    return (index ^ (index >> 4) ^ (index >> 8) ^ (index >> 12)) & 15


def pattern_frame(data, blank, count):
    frame = bytearray(blank)
    if 'bit' in data:
        bit, inverted, level = data['bit'], data['inverted'], data['level']
        verify = data.get('verify', False)
        if type(inverted) is not bool or type(verify) is not bool:
            raise ValueError('Некорректный тип маски.')
        bits = 4 if verify else max(1, (count - 1).bit_length())
        if type(bit) is not int or not 0 <= bit < bits:
            raise ValueError('Некорректный разряд LED.')
        if type(level) is not int or not 1 <= level <= 255:
            raise ValueError('Некорректная яркость.')
        codes = map(led_checksum, range(count)) if verify else range(count)
        channel = 0 if verify else 1
        frame[channel::3] = bytes(level if bool(code & (1 << bit)) != inverted else 0 for code in codes)
        return frame

    index = data['index']
    if type(index) is not int or not -2 <= index < count:
        raise ValueError('Некорректный индекс LED.')
    if index == -2:
        frame[1::3] = bytes([65]) * count
    elif index >= 0:
        level = data['level']
        if type(level) is not int or not 1 <= level <= 255:
            raise ValueError('Некорректная яркость.')
        frame[index * 3 + 1] = level
    return frame


def save_view(data, count, folder):
    width, height = data['size']
    if not all(type(n) is int and 0 < n <= 8192 for n in (width, height)):
        raise ValueError('Некорректное разрешение камеры.')
    for x, y in (data['top'], data['base'], *data['points'].values()):
        if not (math.isfinite(x) and math.isfinite(y) and 0 <= x < width and 0 <= y < height):
            raise ValueError('Координата за границей кадра.')
    if any(not key.isdecimal() or not 0 <= int(key) < count for key in data['points']):
        raise ValueError('Некорректный индекс LED.')
    if len(data['points']) < 12:
        raise ValueError('Нужно хотя бы 12 найденных LED в этом ракурсе.')
    folder.mkdir(parents=True, exist_ok=True)
    name = datetime.now().strftime('view-%Y%m%d-%H%M%S-%f.json')
    data['count'] = count
    temporary = folder / (name + '.tmp')
    temporary.write_text(json.dumps(data, ensure_ascii=False) + '\n')
    temporary.replace(folder / name)
    return name


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, content_type='application/json', status=200):
        if content_type == 'application/json':
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/':
            self.reply((ASSETS / 'index.html').read_bytes(), 'text/html; charset=utf-8')
        elif self.path == '/music':
            self.reply((ASSETS / 'music.html').read_bytes(), 'text/html; charset=utf-8')
        elif self.path in ('/camera.js', '/decode.js'):
            self.reply((ASSETS / self.path[1:]).read_bytes(), 'text/javascript; charset=utf-8')
        elif self.path in ('/music/controller.js', '/music/visuals.js', '/music/audio-clock.js',
                           '/music/blue-flares.js', '/music/red-rain.js', '/music/music-fire.js'):
            self.reply((ASSETS / self.path[1:]).read_bytes(), 'text/javascript; charset=utf-8')
        elif self.path == '/music/map':
            try:
                led_map = json.loads(self.server.map_path.read_text())
                if led_map['count'] != self.server.device.count:
                    raise ValueError('Число LED на карте не совпадает с контроллером.')
            except FileNotFoundError:
                self.reply({'error': '3D-карта пока не создана.'}, status=404)
            except (OSError, ValueError, KeyError) as exc:
                self.reply({'error': str(exc)}, status=400)
            else:
                strip = self.server.music_strip
                if strip is not None:
                    led_map['strip'] = {'name': strip.name, 'host': self.server.music_strip_host, 'count': strip.count}
                elif self.server.music_strip_host:
                    led_map['strip_error'] = f'Лента {self.server.music_strip_host} недоступна.'
                self.reply(led_map)
        elif self.path == '/info':
            device = self.server.device
            self.reply({'name': device.name, 'count': device.count,
                        'step_over_height': self.server.step_over_height,
                        'views': len(list(self.server.folder.glob('view-*.json')))})
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path == '/music/frame':
            self.music_frame()
            return
        if self.headers.get_content_type() != 'application/json':
            self.reply({'error': 'Ожидался JSON.'}, status=415)
            return
        self.connection.settimeout(4)
        try:
            size = int(self.headers.get('Content-Length', 0))
            if not 0 < size <= 1_000_000:
                raise ValueError('Некорректный размер запроса.')
            data = json.loads(self.rfile.read(size))
            device = self.server.device
            if self.path == '/frame':
                frame = pattern_frame(data, device.blank, device.count)
                device.send(frame)
                time.sleep(0.022)
                device.send(frame)
                result = {}
            elif self.path == '/view':
                result = {'file': save_view(data, device.count, self.server.folder)}
            else:
                self.send_error(404)
                return
        except (ValueError, KeyError, TypeError, AttributeError, OSError) as exc:
            self.reply({'error': str(exc)}, status=400)
            return
        self.reply(result)

    def music_frame(self):
        if self.headers.get_content_type() != 'application/octet-stream':
            self.reply({'error': 'Ожидался RGB-кадр.'}, status=415)
            return
        self.connection.settimeout(2)
        try:
            size = int(self.headers.get('Content-Length', 0))
            device = self.server.device
            strip = self.server.music_strip
            tree_size = len(device.blank)
            total_size = tree_size + (len(strip.blank) if strip else 0)
            if size not in (tree_size, total_size):
                raise ValueError('Длина RGB-кадра не совпадает с числом LED.')
            frame = self.rfile.read(size)
            if len(frame) != size:
                raise ValueError('Получен неполный RGB-кадр.')
            device.send(frame[:tree_size])
            if size > tree_size:
                strip.send(frame[tree_size:])
        except (ValueError, OSError) as exc:
            self.reply({'error': str(exc)}, status=400)
            return
        self.reply({})

    def log_message(self, format, *args):
        pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host', default=DEFAULT_HOST)
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--data', type=Path, default=Path('captures'))
    parser.add_argument('--map', type=Path, default=Path('map.json'))
    parser.add_argument('--music-strip-host', default=MUSIC_STRIP_HOST, help='Адрес линейной ленты для музыкальных эффектов')
    parser.add_argument('--tree-height-cm', type=float, default=180)
    parser.add_argument('--max-led-spacing-cm', type=float, default=20)
    args = parser.parse_args()
    if not all(math.isfinite(value) and value > 0 for value in (args.tree_height_cm, args.max_led_spacing_cm)):
        parser.error('Высота и максимальный шаг LED должны быть положительными числами.')
    if args.music_strip_host and args.music_strip_host == args.host:
        parser.error('Для ленты и ёлки нужны разные адреса WLED.')
    try:
        device = WLED(args.host)
        with HTTPServer(('127.0.0.1', args.port), Handler) as server:
            server.device = device
            server.folder = args.data
            server.map_path = args.map
            server.step_over_height = args.max_led_spacing_cm / args.tree_height_cm
            server.music_strip_host = args.music_strip_host
            server.music_strip = None
            if args.music_strip_host:
                try:
                    server.music_strip = WLED(args.music_strip_host)
                except (OSError, ValueError, KeyError) as exc:
                    print(f'Лента {args.music_strip_host}: {exc}', flush=True)
                else:
                    print(f'Музыкальная лента {args.music_strip_host} · {server.music_strip.count} LED', flush=True)
            print(f'{device.name} · {device.count} LED · http://127.0.0.1:{server.server_port}', flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
            finally:
                device.close()
                if server.music_strip:
                    server.music_strip.close()
    except (OSError, URLError, ValueError) as exc:
        parser.exit(1, f'{exc}\n')


if __name__ == '__main__':
    main()
