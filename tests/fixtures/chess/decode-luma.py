"""Decode complete scrcpy H.264 packets; output only luma from the chess crop."""
import argparse
import struct
import sys

import av

parser = argparse.ArgumentParser()
parser.add_argument("crop", nargs=4, type=int, metavar=("X", "Y", "WIDTH", "HEIGHT"))
args = parser.parse_args()
x, y, width, height = args.crop
assert x >= 0 and y >= 0 and 0 < width <= 1536 and 0 < height <= 1536
stream, output = sys.stdin.buffer, sys.stdout.buffer
codec = av.CodecContext.create("h264", "r")
codec.thread_count = 1  # Avoid decoder frame-thread buffering.
settings = b""
while header := stream.read(12):
    length, pts = struct.unpack(">Iq", header)
    if length > 8 * 1024 * 1024:
        raise ValueError("oversize H.264 packet")
    data = stream.read(length)
    if len(data) != length:
        raise EOFError("truncated H.264 packet")
    if pts < 0:
        settings = data
        continue
    p = av.Packet(settings + data)
    settings = b""
    p.pts = pts
    for frame in codec.decode(p):
        if x + width > frame.width or y + height > frame.height:
            raise ValueError("crop falls outside decoded frame")
        if frame.format.name not in ("yuv420p", "yuvj420p", "nv12"):
            raise ValueError("unexpected decoder pixel format: " + frame.format.name)
        plane = frame.planes[0]
        luma = memoryview(plane)
        output.write(struct.pack(">q", frame.pts))
        for row in range(y, y + height):
            offset = row * plane.line_size + x
            output.write(luma[offset : offset + width])
        output.flush()
