using System;
using System.Collections.Generic;
using System.IO;
using System.Numerics;
using Microsoft.Azure.Kinect.BodyTracking;
using Microsoft.Azure.Kinect.Sensor;

internal sealed class AzureCapture : ICapture, IDisposable
{
	private readonly Device device;

	private readonly Tracker tracker;

	private readonly Calibration calibration;

	public string Name => "azure";

	public AzureCapture()
	{
		if (Device.GetInstalledCount() == 0)
		{
			throw new InvalidOperationException("Azure Kinect DK not found.");
		}
		device = Device.Open();
		try
		{
			device.StartCameras(new DeviceConfiguration
			{
				CameraFPS = FPS.FPS30,
				ColorFormat = ImageFormat.ColorMJPG,
				ColorResolution = ColorResolution.R720p,
				DepthMode = DepthMode.NFOV_Unbinned,
				SynchronizedImagesOnly = true
			});
			calibration = device.GetCalibration();
			TrackerConfiguration configuration = TrackerConfiguration.Default;
			configuration.ModelPath = Path.Combine(AppContext.BaseDirectory, "dnn_model_2_0_op11.onnx");
			configuration.ProcessingMode = TrackerProcessingMode.DirectML;
			try
			{
				tracker = Tracker.Create(calibration, configuration);
			}
			catch (Exception ex)
			{
				Console.WriteLine("Azure DirectML unavailable: " + ex.Message + ". Trying CPU.");
				configuration.ProcessingMode = TrackerProcessingMode.Cpu;
				tracker = Tracker.Create(calibration, configuration);
			}
		}
		catch
		{
			device.Dispose();
			throw;
		}
	}

	public Reading? Read(bool includeColor)
	{
		try
		{
			using Capture capture = device.GetCapture(TimeSpan.FromMilliseconds(250L));
			tracker.EnqueueCapture(capture, TimeSpan.Zero);
		}
		catch (TimeoutException)
		{
		}
		using Frame frame = tracker.PopResult(TimeSpan.FromMilliseconds(100L), throwOnTimeout: false);
		if (frame == null)
		{
			return null;
		}
		using Capture capture2 = (includeColor ? frame.Capture : null);
		using Image image = capture2?.Color;
		List<Skeleton> list = new List<Skeleton>();
		for (uint num = 0u; num < frame.NumberOfBodies; num++)
		{
			Body body = frame.GetBody(num);
			Microsoft.Azure.Kinect.BodyTracking.Skeleton skeleton = body.Skeleton;
			Dictionary<string, Joint> dictionary = new Dictionary<string, Joint>();
			Dictionary<string, Point> dictionary2 = new Dictionary<string, Point>();
			(string, JointId)[] azure = JointNames.Azure;
			for (int i = 0; i < azure.Length; i++)
			{
				(string, JointId) tuple = azure[i];
				string item = tuple.Item1;
				JointId item2 = tuple.Item2;
				Microsoft.Azure.Kinect.BodyTracking.Joint joint = skeleton.GetJoint(item2);
				Vector3 position = joint.Position;
				dictionary[item] = new Joint(position.X / 1000f, position.Y / 1000f, position.Z / 1000f, joint.ConfidenceLevel >= JointConfidenceLevel.Medium);
				if (image == null || !dictionary[item].Tracked)
				{
					continue;
				}
				Vector2? vector = calibration.TransformTo2D(position, CalibrationDeviceType.Depth, CalibrationDeviceType.Color);
				if (vector.HasValue)
				{
					Vector2 valueOrDefault = vector.GetValueOrDefault();
					if (float.IsFinite(valueOrDefault.X) && float.IsFinite(valueOrDefault.Y))
					{
						dictionary2[item] = new Point(valueOrDefault.X / (float)image.WidthPixels, valueOrDefault.Y / (float)image.HeightPixels);
					}
				}
			}
			if (dictionary["leftHip"].Tracked && dictionary["rightHip"].Tracked)
			{
				list.Add(new Skeleton(body.Id.ToString(), dictionary, dictionary2));
			}
		}
		return new Reading(list.ToArray(), image?.Memory.ToArray());
	}

	public void Dispose()
	{
		tracker.Dispose();
		device.Dispose();
	}
}
