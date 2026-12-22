using System;
using System.IO;
using System.Net.WebSockets;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.FileProviders;

public class Program
{
	private static async Task Main(string[] args)
	{
		string fullPath = Path.GetFullPath(Argument(args, "--root", Directory.GetCurrentDirectory()));
		string device = Argument(args, "--device", "auto");
		int value = int.Parse(Argument(args, "--port", "8765"));
		bool flag;
		switch (device)
		{
		case "auto":
		case "azure":
		case "v2":
		case "mock":
			flag = true;
			break;
		default:
			flag = false;
			break;
		}
		if (!flag)
		{
			throw new ArgumentException("--device must be auto, azure, v2, or mock.");
		}
		if (!File.Exists(Path.Combine(fullPath, "index.html")))
		{
			throw new DirectoryNotFoundException("No index.html in " + fullPath);
		}
		WebApplicationBuilder webApplicationBuilder = WebApplication.CreateBuilder(new WebApplicationOptions
		{
			Args = Array.Empty<string>()
		});
		webApplicationBuilder.WebHost.UseUrls($"http://127.0.0.1:{value}");
		WebApplication app = webApplicationBuilder.Build();
		FileExtensionContentTypeProvider fileExtensionContentTypeProvider = new FileExtensionContentTypeProvider();
		fileExtensionContentTypeProvider.Mappings[".mjs"] = "text/javascript";
		fileExtensionContentTypeProvider.Mappings[".wasm"] = "application/wasm";
		fileExtensionContentTypeProvider.Mappings[".tflite"] = "application/octet-stream";
		using (PhysicalFileProvider files = new PhysicalFileProvider(fullPath))
		{
			app.UseDefaultFiles(new DefaultFilesOptions
			{
				FileProvider = files
			});
			app.UseStaticFiles(new StaticFileOptions
			{
				FileProvider = files,
				ContentTypeProvider = fileExtensionContentTypeProvider,
				OnPrepareResponse = (StaticFileResponseContext context) =>
				{
					context.Context.Response.Headers.CacheControl = "no-cache";
				}
			});
			WebSocketOptions webSocketOptions = new WebSocketOptions();
			webSocketOptions.AllowedOrigins.Add($"http://127.0.0.1:{value}");
			webSocketOptions.AllowedOrigins.Add($"http://localhost:{value}");
			app.UseWebSockets(webSocketOptions);
			V2Runtime.Register();
			CaptureLoop capture = new CaptureLoop(device, fullPath);
			app.MapGet("/health", (Func<IResult>)(() => Results.Ok(new
			{
				app = "tangsancai",
				mode = device,
				sensor = capture.Latest.Header
			})));
			app.MapGet("/kinect", async (HttpContext context) =>
			{
				if (!context.WebSockets.IsWebSocketRequest)
				{
					context.Response.StatusCode = 400;
					return;
				}
				using WebSocket socket = await context.WebSockets.AcceptWebSocketAsync();
				using CancellationTokenSource stop = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted, app.Lifetime.ApplicationStopping);
				Task receive = ReadClient(socket, stop.Token);
				capture.AddClient();
				try
				{
					int num;
					_ = num - 1;
					_ = 1;
					try
					{
						SensorPacket sent = null;
						while (!receive.IsCompleted && !stop.IsCancellationRequested)
						{
							SensorPacket packet = capture.Latest;
							if (packet != sent)
							{
								await socket.SendAsync(packet.Wire, WebSocketMessageType.Binary, endOfMessage: true, stop.Token);
								sent = packet;
							}
							await Task.Delay(15, stop.Token);
						}
					}
					catch (Exception ex) when ((ex is WebSocketException || ex is OperationCanceledException) ? true : false)
					{
					}
				}
				finally
				{
					capture.RemoveClient();
					await stop.CancelAsync();
					await receive;
				}
			});
			Task captureTask = Task.Run(() =>
			{
				capture.Run(app.Lifetime.ApplicationStopping);
			});
			await app.RunAsync();
			await captureTask;
		}
		static string Argument(string[] array, string name, string fallback)
		{
			int num = Array.IndexOf(array, name);
			if (num < 0 || num + 1 >= array.Length)
			{
				return fallback;
			}
			return array[num + 1];
		}
		static async Task ReadClient(WebSocket socket, CancellationToken cancellation)
		{
			try
			{
				byte[] buffer = new byte[32];
				while (socket.State == WebSocketState.Open && (await socket.ReceiveAsync(buffer, cancellation)).MessageType != WebSocketMessageType.Close)
				{
				}
			}
			catch (Exception ex) when ((ex is WebSocketException || ex is OperationCanceledException) ? true : false)
			{
			}
		}
	}
}
