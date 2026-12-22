using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using Microsoft.Kinect;

internal sealed class V2Capture : ICapture, IDisposable
{
	private readonly KinectSensor sensor;

	private readonly MultiSourceFrameReader reader;

	private readonly BodyFrameReader bodyReader;

	private readonly Body[] bodies = new Body[6];

	private readonly Body[] colorBodies = new Body[6];

	private readonly Bitmap preview = new Bitmap(640, 360, PixelFormat.Format32bppRgb);

	private readonly MemoryStream jpeg = new MemoryStream();

	public string Name => "v2";

	public V2Capture()
	{
		sensor = KinectSensor.GetDefault() ?? throw new InvalidOperationException("Kinect v2 runtime or device not found.");
		sensor.Open();
		try
		{
			reader = sensor.OpenMultiSourceFrameReader((FrameSourceTypes)33);
			bodyReader = sensor.BodyFrameSource.OpenReader();
		}
		catch
		{
			sensor.Close();
			throw;
		}
	}

	public Reading? Read(bool includeColor)
	{
		//IL_010f: Unknown result type (might be due to invalid IL or missing references)
		//IL_0114: Unknown result type (might be due to invalid IL or missing references)
		//IL_0118: Unknown result type (might be due to invalid IL or missing references)
		//IL_011a: Unknown result type (might be due to invalid IL or missing references)
		//IL_011f: Unknown result type (might be due to invalid IL or missing references)
		//IL_0121: Unknown result type (might be due to invalid IL or missing references)
		//IL_0123: Unknown result type (might be due to invalid IL or missing references)
		//IL_0128: Unknown result type (might be due to invalid IL or missing references)
		//IL_012e: Unknown result type (might be due to invalid IL or missing references)
		//IL_0136: Unknown result type (might be due to invalid IL or missing references)
		//IL_013e: Unknown result type (might be due to invalid IL or missing references)
		//IL_0145: Unknown result type (might be due to invalid IL or missing references)
		//IL_0147: Unknown result type (might be due to invalid IL or missing references)
		//IL_014d: Invalid comparison between Unknown and I4
		//IL_0168: Unknown result type (might be due to invalid IL or missing references)
		//IL_016a: Unknown result type (might be due to invalid IL or missing references)
		//IL_016f: Unknown result type (might be due to invalid IL or missing references)
		//IL_0171: Unknown result type (might be due to invalid IL or missing references)
		//IL_0173: Unknown result type (might be due to invalid IL or missing references)
		//IL_0179: Invalid comparison between Unknown and I4
		//IL_0186: Unknown result type (might be due to invalid IL or missing references)
		//IL_0188: Unknown result type (might be due to invalid IL or missing references)
		//IL_018d: Unknown result type (might be due to invalid IL or missing references)
		//IL_0192: Unknown result type (might be due to invalid IL or missing references)
		//IL_0194: Unknown result type (might be due to invalid IL or missing references)
		//IL_01a2: Unknown result type (might be due to invalid IL or missing references)
		//IL_01b4: Unknown result type (might be due to invalid IL or missing references)
		//IL_01c8: Unknown result type (might be due to invalid IL or missing references)
		BodyFrame val = bodyReader.AcquireLatestFrame();
		try
		{
			if (val == null)
			{
				return null;
			}
			MultiSourceFrame val2 = (includeColor ? reader.AcquireLatestFrame() : null);
			ColorFrame val3 = ((val2 != null) ? val2.ColorFrameReference.AcquireFrame() : null);
			try
			{
				BodyFrame val4 = ((val3 == null) ? null : val2.BodyFrameReference.AcquireFrame());
				try
				{
					if (val4 != null)
					{
						val4.GetAndRefreshBodyData((IList<Body>)colorBodies);
					}
					val.GetAndRefreshBodyData((IList<Body>)bodies);
					List<Skeleton> list = new List<Skeleton>();
					Body[] array = bodies;
					foreach (Body body in array)
					{
						if (!body.IsTracked)
						{
							continue;
						}
						Dictionary<string, Joint> dictionary = new Dictionary<string, Joint>();
						Dictionary<string, Point> dictionary2 = new Dictionary<string, Point>();
						Body val5 = ((val4 == null) ? null : Array.Find(colorBodies, (Body candidate) => candidate != null && candidate.IsTracked && candidate.TrackingId == body.TrackingId));
						IReadOnlyDictionary<JointType, Joint> joints = body.Joints;
						IReadOnlyDictionary<JointType, Joint> readOnlyDictionary = ((val5 != null) ? val5.Joints : null);
						(string, JointType)[] v = JointNames.V2;
						for (int num = 0; num < v.Length; num++)
						{
							(string, JointType) tuple = v[num];
							string item = tuple.Item1;
							JointType item2 = tuple.Item2;
							Joint val6 = joints[item2];
							CameraSpacePoint position = val6.Position;
							dictionary[item] = new Joint(0f - position.X, 0f - position.Y, position.Z, (int)val6.TrackingState == 2);
							if (val3 == null || readOnlyDictionary == null)
							{
								continue;
							}
							Joint val7 = readOnlyDictionary[item2];
							if ((int)val7.TrackingState == 2)
							{
								ColorSpacePoint val8 = sensor.CoordinateMapper.MapCameraPointToColorSpace(val7.Position);
								if (float.IsFinite(val8.X) && float.IsFinite(val8.Y))
								{
									dictionary2[item] = new Point(val8.X / (float)val3.FrameDescription.Width, val8.Y / (float)val3.FrameDescription.Height);
								}
							}
						}
						if (dictionary["leftHip"].Tracked && dictionary["rightHip"].Tracked)
						{
							list.Add(new Skeleton(body.TrackingId.ToString(), dictionary, dictionary2));
						}
					}
					return new Reading(list.ToArray(), (val3 == null) ? null : EncodeColor(val3));
				}
				finally
				{
					((IDisposable)val4)?.Dispose();
				}
			}
			finally
			{
				((IDisposable)val3)?.Dispose();
			}
		}
		finally
		{
			((IDisposable)val)?.Dispose();
		}
	}

	private unsafe byte[] EncodeColor(ColorFrame color)
	{
		//IL_0019: Unknown result type (might be due to invalid IL or missing references)
		//IL_001f: Invalid comparison between Unknown and I4
		int width = color.FrameDescription.Width;
		int height = color.FrameDescription.Height;
		if ((int)color.RawColorImageFormat == 5)
		{
			KinectBuffer val = color.LockRawImageBuffer();
			try
			{
				if (val.Size < (long)width * (long)height * 2)
				{
					throw new InvalidDataException("Incomplete Kinect YUY2 frame");
				}
				BitmapData bitmapData = preview.LockBits(new Rectangle(0, 0, preview.Width, preview.Height), ImageLockMode.WriteOnly, preview.PixelFormat);
				try
				{
					for (int i = 0; i < bitmapData.Height; i++)
					{
						byte* ptr = (byte*)(val.UnderlyingBuffer + i * height / bitmapData.Height * width * 2);
						byte* ptr2 = (byte*)(bitmapData.Scan0 + i * bitmapData.Stride);
						int num = 0;
						while (num < bitmapData.Width)
						{
							int num2 = num * width / bitmapData.Width;
							byte* ptr3 = ptr + (num2 & -2) * 2;
							int num3 = 298 * (ptr3[(num2 & 1) * 2] - 16) + 128;
							int num4 = ptr3[1] - 128;
							int num5 = ptr3[3] - 128;
							*ptr2 = (byte)Math.Clamp(num3 + 516 * num4 >> 8, 0, 255);
							ptr2[1] = (byte)Math.Clamp(num3 - 100 * num4 - 208 * num5 >> 8, 0, 255);
							ptr2[2] = (byte)Math.Clamp(num3 + 409 * num5 >> 8, 0, 255);
							num++;
							ptr2 += 4;
						}
					}
				}
				finally
				{
					preview.UnlockBits(bitmapData);
				}
			}
			finally
			{
				((IDisposable)val)?.Dispose();
			}
		}
		else
		{
			using Bitmap bitmap = new Bitmap(width, height, PixelFormat.Format32bppRgb);
			BitmapData bitmapData2 = bitmap.LockBits(new Rectangle(0, 0, width, height), ImageLockMode.WriteOnly, bitmap.PixelFormat);
			try
			{
				color.CopyConvertedFrameDataToIntPtr(bitmapData2.Scan0, (uint)(bitmapData2.Stride * height), (ColorImageFormat)3);
			}
			finally
			{
				bitmap.UnlockBits(bitmapData2);
			}
			using Graphics graphics = Graphics.FromImage(preview);
			graphics.DrawImage(bitmap, 0, 0, preview.Width, preview.Height);
		}
		jpeg.SetLength(0L);
		preview.Save(jpeg, ImageFormat.Jpeg);
		return jpeg.ToArray();
	}

	public void Dispose()
	{
		bodyReader.Dispose();
		reader.Dispose();
		sensor.Close();
		preview.Dispose();
		jpeg.Dispose();
	}
}
