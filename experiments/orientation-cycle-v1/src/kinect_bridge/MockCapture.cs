using System.Diagnostics;

sealed class MockCapture(string root) : ICapture
{
    private readonly Stopwatch time = Stopwatch.StartNew();
    private readonly byte[] rgb = File.ReadAllBytes(Path.Combine(root, "assets", "simulation", "red-shirt.jpg"));
    private readonly Dictionary<string, Point> projection = new()
    {
        ["rightShoulder"] = new(.64f, .26f), ["leftShoulder"] = new(.92f, .25f),
        ["rightHip"] = new(.55f, .61f), ["leftHip"] = new(.95f, .63f)
    };
    public string Name => "mock";

    public Reading Read(bool includeColor)
    {
        Thread.Sleep(33);
        var seconds = time.Elapsed.TotalSeconds;
        if (seconds < 2 || seconds > 85) return new([], null);
        var sway = (float)Math.Sin(seconds * 5) * .065f;
        var lift = seconds >= 17 && seconds < 21;
        Dictionary<string, Joint> joints = new()
        {
            ["leftShoulder"] = new(.20f + sway, -.50f, 2, true),
            ["rightShoulder"] = new(-.20f + sway, -.50f, 2, true),
            ["leftElbow"] = new(.29f + sway, -.30f, 2, true),
            ["rightElbow"] = new(-.29f + sway, -.30f, 2, true),
            ["leftWrist"] = new(.34f + sway, lift ? -.64f : -.05f, 2, true),
            ["rightWrist"] = new(-.34f + sway, -.05f, 2, true),
            ["leftHip"] = new(.15f + sway, 0, 2, true),
            ["rightHip"] = new(-.15f + sway, 0, 2, true)
        };
        // After awakening, feed a four-second turn through the normal socket path.
        var yaw = (float)(Math.Max(0, seconds - 22) * Math.PI / 2);
        foreach (var name in joints.Keys.ToArray())
        {
            var joint = joints[name];
            var x = joint.X - sway;
            joints[name] = joint with
            {
                X = x * MathF.Cos(yaw) + sway,
                Z = 2 + x * MathF.Sin(yaw)
            };
        }
        var q = System.Numerics.Quaternion.CreateFromAxisAngle(System.Numerics.Vector3.UnitY, -yaw);
        var rotation = new JointOrientation(q.X, q.Y, q.Z, q.W, true);
        return new([new("mock-1", joints, projection, new(rotation, rotation))], includeColor ? rgb : null);
    }

    public void Dispose() { }
}
