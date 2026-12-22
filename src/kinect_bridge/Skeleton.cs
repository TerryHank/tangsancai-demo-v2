using System.Collections.Generic;

internal record Skeleton(string Id, Dictionary<string, Joint> Joints, Dictionary<string, Point> ColorJoints)
{
	public float Distance => Joints["leftHip"].Z + Joints["rightHip"].Z;
}
