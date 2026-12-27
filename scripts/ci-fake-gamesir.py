#!/usr/bin/env python3
"""CI (Linux, as root): a pretend GameSir Tarantula 8K in PC mode, made with the kernel's uhid.

It behaves like the real one on its own USB channel, as described by the Deadband project: a report 0x12 with all
buttons, many times a second, but only while the keep-alive (0f f2) comes in.
Usage: ci-fake-gamesir.py <folder>
  Write button names ("c1", "t1 t2") to <folder>/press: they're held together for 0.15 s, and the file is removed.
  A file <folder>/stop ends it. What the app does is printed: opened, keep-alive, closed, and anything else it sends.
"""
import os
import select
import struct
import sys
import time

folder = sys.argv[1]
press_file, stop_file = os.path.join(folder, 'press'), os.path.join(folder, 'stop')

DESTROY, OPEN, CLOSE, OUTPUT, CREATE2, INPUT2 = 1, 4, 5, 6, 11, 12
DESCRIPTOR = bytes.fromhex(
    '06f0ff 0901 a101'                    # vendor page fff0
    '850f 0902 1500 26ff00 7508 953f 9102'  # 0f: commands to the controller, 63 bytes
    '8510 0903 953f 8102'                 # 10: its answers
    '8512 0904 953f 8102'                 # 12: everything it reports
    'c0')
# name: (byte, bit)
BUTTONS = {'share': (60, 0x02), 'l4': (60, 0x08), 'r4': (60, 0x10), 'm': (60, 0x20),
           'c1': (61, 0x01), 'c2': (61, 0x02), 'c3': (61, 0x04), 'c4': (61, 0x08),
           't1': (61, 0x10), 't2': (61, 0x20), 't3': (61, 0x40)}


def say(*words):
    print(*words, flush=True)


def report(count, held):
    r = bytearray(64)
    r[0:6] = bytes([0x12, 128, 128, 128, 128, 0x0F])
    r[7] = count & 0xFF
    r[14:25] = os.urandom(11)  # the motion sensors never sit still
    r[58] = 0x0F
    for name in held:
        byte, bit = BUTTONS[name]
        r[byte] |= bit
    return bytes(r)


fd = os.open('/dev/uhid', os.O_RDWR | os.O_NONBLOCK)
os.write(fd, struct.pack('<I128s64s64sHHIIII4096s', CREATE2, b'GameSir-Tarantula Pro 8K', b'', b'', len(DESCRIPTOR),
                         3, 0x3537, 0x103D, 0x0242, 0, DESCRIPTOR))
say('plugged in')
end = time.time() + 400
alive_until = 0.0
held, held_until, count = [], 0.0, 0
while time.time() < end and not os.path.exists(stop_file):
    ready, _, _ = select.select([fd], [], [], 0.002)
    now = time.time()
    if ready:
        event = os.read(fd, 4380)
        kind = struct.unpack_from('<I', event)[0]
        if kind == OPEN:
            say('opened')
        elif kind == CLOSE:
            say('closed')
        elif kind == OUTPUT:
            size = struct.unpack_from('<H', event, 4 + 4096)[0]
            data = event[4:4 + size]
            if data == bytes([0x0F, 0xF2]) + bytes(62):
                if now > alive_until:
                    say('keep-alive')
                alive_until = now + 1.2
            else:
                say('UNEXPECTED', data.hex())
    if held and now > held_until:
        held = []
        say('let go')
    if not held and os.path.exists(press_file):
        with open(press_file) as f:
            held = [n for n in f.read().split() if n in BUTTONS]
        os.remove(press_file)
        held_until = now + 0.15
        say('pressed', *held)
    if now < alive_until:
        count += 1
        os.write(fd, struct.pack('<IH', INPUT2, 64) + report(count, held))
os.write(fd, struct.pack('<I', DESTROY))
say('unplugged')
