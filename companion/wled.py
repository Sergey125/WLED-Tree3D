"""Send temporary WLED realtime RGB frames."""

import json
import socket
from urllib.request import urlopen

DEFAULT_HOST = '192.168.0.49'


def read_json(host, path):
    with urlopen(f'http://{host}/json/{path}', timeout=3) as response:
        return json.load(response)


class WLED:
    def __init__(self, host):
        info = read_json(host, 'info')
        self.name = info['name']
        self.count = info['leds']['count']
        self.address = (host, info['udpport'])
        if not 0 < self.count <= 65536:
            raise ValueError(f'Некорректное число LED: {self.count}')
        if read_json(host, 'state').get('lor', 0):
            raise ValueError('Отключите Live override в интерфейсе WLED.')
        self.socket = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.blank = bytes(self.count * 3)

    def send(self, rgb):
        if len(rgb) != len(self.blank):
            raise ValueError('Размер RGB-кадра не совпадает с числом LED.')
        for start in range(0, self.count, 480):
            header = bytes((4, 2)) + start.to_bytes(2, 'big')
            self.socket.sendto(header + rgb[start * 3:(start + 480) * 3], self.address)

    def close(self):
        self.socket.close()
