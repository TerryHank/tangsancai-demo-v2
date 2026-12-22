using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;

internal sealed class MockCapture(string root) : ICapture, IDisposable
{
	private readonly Stopwatch time = Stopwatch.StartNew();

	private readonly byte[] rgb = File.ReadAllBytes(Path.Combine(root, "assets", "simulation", "red-shirt.jpg"));

	private readonly Dictionary<string, Point> projection = new Dictionary<string, Point>
	{
		["rightShoulder"] = new Point(0.64f, 0.26f),
		["leftShoulder"] = new Point(0.92f, 0.25f),
		["rightHip"] = new Point(0.55f, 0.61f),
		["leftHip"] = new Point(0.95f, 0.63f)
	};

	public string Name => "mock";

	public Reading Read(bool includeColor)
	{
		Thread.Sleep(33);
		double totalSeconds = time.Elapsed.TotalSeconds;
		if (totalSeconds < 2.0 || totalSeconds > 85.0)
		{
			return new Reading(Array.Empty<Skeleton>(), null);
		}
		float num = (float)Math.Sin(totalSeconds * 5.0) * 0.065f;
		bool flag = totalSeconds >= 17.0 && (totalSeconds < 21.0 || totalSeconds % 3.0 < 1.8);
		Dictionary<string, Joint> joints = new Dictionary<string, Joint>
		{
			["leftShoulder"] = new Joint(0.2f + num, -0.5f, 2f, Tracked: true),
			["rightShoulder"] = new Joint(-0.2f + num, -0.5f, 2f, Tracked: true),
			["leftElbow"] = new Joint(0.29f + num, -0.3f, 2f, Tracked: true),
			["rightElbow"] = new Joint(-0.29f + num, -0.3f, 2f, Tracked: true),
			["leftWrist"] = new Joint(0.34f + num, flag ? (-0.64f) : (-0.05f), 2f, Tracked: true),
			["rightWrist"] = new Joint(-0.34f + num, -0.05f, 2f, Tracked: true),
			["leftHip"] = new Joint(0.15f + num, 0f, 2f, Tracked: true),
			["rightHip"] = new Joint(-0.15f + num, 0f, 2f, Tracked: true)
		};
		return new Reading(new Skeleton[1]
		{
			new Skeleton("mock-1", joints, projection)
		}, includeColor ? rgb : null);
	}

	public void Dispose()
	{
	}
}
