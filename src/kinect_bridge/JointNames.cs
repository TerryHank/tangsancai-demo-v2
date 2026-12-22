using Microsoft.Azure.Kinect.BodyTracking;
using Microsoft.Kinect;

internal static class JointNames
{
	public static readonly (string, JointId)[] Azure = new (string, JointId)[8]
	{
		("leftShoulder", JointId.ShoulderLeft),
		("rightShoulder", JointId.ShoulderRight),
		("leftElbow", JointId.ElbowLeft),
		("rightElbow", JointId.ElbowRight),
		("leftWrist", JointId.WristLeft),
		("rightWrist", JointId.WristRight),
		("leftHip", JointId.HipLeft),
		("rightHip", JointId.HipRight)
	};

	public static readonly (string, JointType)[] V2 = new (string, JointType)[8]
	{
		("leftShoulder", (JointType)4),
		("rightShoulder", (JointType)8),
		("leftElbow", (JointType)5),
		("rightElbow", (JointType)9),
		("leftWrist", (JointType)6),
		("rightWrist", (JointType)10),
		("leftHip", (JointType)12),
		("rightHip", (JointType)16)
	};
}
