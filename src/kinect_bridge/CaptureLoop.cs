using System;
using System.Buffers.Binary;
using System.Diagnostics;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Threading;

internal sealed class CaptureLoop(string mode, string root)
{
	private static readonly JsonSerializerOptions Json = new JsonSerializerOptions(JsonSerializerDefaults.Web);

	private readonly Stopwatch clock = Stopwatch.StartNew();

	private long frameId;

	private volatile SensorPacket latest = Encode(new FrameHeader(0L, 0L, "none", "waiting", null, null, null, null));

	private int clients;

	public SensorPacket Latest => latest;

	public void AddClient()
	{
		Interlocked.Increment(ref clients);
	}

	public void RemoveClient()
	{
		Interlocked.Decrement(ref clients);
	}

	public void Run(CancellationToken cancellation)
	{
		while (!cancellation.IsCancellationRequested)
		{
			if (mode == "mock" && Volatile.Read(in clients) == 0)
			{
				cancellation.WaitHandle.WaitOne(100);
				continue;
			}
			try
			{
				using ICapture capture = Open();
				Console.WriteLine("Sensor opened: " + capture.Name);
				ReadFrames(capture, cancellation);
				if (mode == "mock")
				{
					Publish("mock", "waiting");
				}
			}
			catch (Exception ex)
			{
				Publish(mode, "waiting", null, null, ex.Message);
				Console.WriteLine("Sensor waiting (" + mode + "): " + ex.Message);
				cancellation.WaitHandle.WaitOne(2000);
			}
		}
	}

	private ICapture Open()
	{
		if (mode == "mock")
		{
			return new MockCapture(root);
		}
		if (mode == "azure")
		{
			return new AzureCapture();
		}
		if (mode == "v2")
		{
			return OpenInstalledV2();
		}
		try
		{
			return new AzureCapture();
		}
		catch (Exception ex)
		{
			try
			{
				return OpenInstalledV2();
			}
			catch (Exception ex2)
			{
				throw new InvalidOperationException("Azure DK: " + ex.Message + " | Kinect v2: " + ex2.Message);
			}
		}
	}

	private static ICapture OpenInstalledV2()
	{
		if (!V2Runtime.IsInstalled())
		{
			throw new InvalidOperationException("Install Kinect for Windows Runtime 2.0, then reconnect the sensor.");
		}
		return OpenV2();
	}

	[MethodImpl(MethodImplOptions.NoInlining)]
	private static ICapture OpenV2()
	{
		return new V2Capture();
	}

	private void ReadFrames(ICapture source, CancellationToken cancellation)
	{
		string selectedId = null;
		long num = 0L;
		long elapsedMilliseconds = clock.ElapsedMilliseconds;
		long num2 = elapsedMilliseconds - 200;
		int num3 = ((!(source is V2Capture)) ? 200 : 0);
		while (!cancellation.IsCancellationRequested && (!(mode == "mock") || Volatile.Read(in clients) != 0))
		{
			long elapsedMilliseconds2 = clock.ElapsedMilliseconds;
			Reading reading = source.Read(elapsedMilliseconds2 - num2 >= num3 && Volatile.Read(in clients) > 0);
			if ((object)reading == null)
			{
				if (clock.ElapsedMilliseconds - elapsedMilliseconds > 3000)
				{
					throw new TimeoutException("No capture frames for 3 seconds.");
				}
				cancellation.WaitHandle.WaitOne(10);
				continue;
			}
			elapsedMilliseconds = clock.ElapsedMilliseconds;
			if (reading.Jpeg != null)
			{
				num2 = elapsedMilliseconds;
			}
			Skeleton skeleton = reading.Bodies.FirstOrDefault((Skeleton person) => person.Id == selectedId);
			if ((object)skeleton == null && (selectedId == null || elapsedMilliseconds - num >= 5000))
			{
				skeleton = reading.Bodies.MinBy((Skeleton person) => person.Distance);
				selectedId = skeleton?.Id;
			}
			if ((object)skeleton != null)
			{
				num = elapsedMilliseconds;
			}
			Publish(source.Name, "frame", skeleton, reading.Jpeg);
		}
	}

	private void Publish(string device, string state, Skeleton? body = null, byte[]? jpeg = null, string? detail = null)
	{
		FrameHeader header = new FrameHeader(++frameId, clock.ElapsedMilliseconds, device, state, detail, body?.Id, body?.Joints, (jpeg == null) ? null : body?.ColorJoints);
		latest = Encode(header, jpeg);
	}

	private static SensorPacket Encode(FrameHeader header, byte[]? jpeg = null)
	{
		byte[] array = JsonSerializer.SerializeToUtf8Bytes(header, Json);
		byte[] array2 = new byte[4 + array.Length + (jpeg?.Length ?? 0)];
		BinaryPrimitives.WriteInt32LittleEndian(array2, array.Length);
		array.CopyTo(array2, 4);
		jpeg?.CopyTo(array2, 4 + array.Length);
		return new SensorPacket(header, array2);
	}
}
