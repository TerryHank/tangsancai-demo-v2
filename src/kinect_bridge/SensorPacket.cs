using System;

internal record SensorPacket(FrameHeader Header, ReadOnlyMemory<byte> Wire);
