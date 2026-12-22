using System.Collections.Generic;

internal record FrameHeader(long FrameId, long TimestampMs, string Device, string State, string? Detail, string? BodyId, Dictionary<string, Joint>? Joints, Dictionary<string, Point>? ColorJoints);
