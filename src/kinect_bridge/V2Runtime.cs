using System;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.Loader;

internal static class V2Runtime
{
	public static void Register()
	{
		AssemblyLoadContext.Default.Resolving += (AssemblyLoadContext context, AssemblyName assembly) =>
		{
			if (assembly.Name != "Microsoft.Kinect")
			{
				return (Assembly?)null;
			}
			string folderPath = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
			string text = Path.Combine(folderPath, "Microsoft.NET", "assembly");
			string[] array = new string[2] { "GAC_64", "GAC_MSIL" };
			foreach (string text2 in array)
			{
				InlineArray5<string> buffer = default;
				buffer[0] = text;
				buffer[1] = text2;
				buffer[2] = "Microsoft.Kinect";
				buffer[3] = "v4.0_2.0.0.0__31bf3856ad364e35";
				buffer[4] = "Microsoft.Kinect.dll";
				string text3 = Path.Combine(buffer);
				if (File.Exists(text3))
				{
					return context.LoadFromAssemblyPath(text3);
				}
			}
			string environmentVariable = Environment.GetEnvironmentVariable("KINECTSDK20_DIR");
			if (!string.IsNullOrEmpty(environmentVariable))
			{
				string text4 = Path.Combine(environmentVariable, "Assemblies", "Microsoft.Kinect.dll");
				if (File.Exists(text4))
				{
					return context.LoadFromAssemblyPath(text4);
				}
			}
			return (Assembly?)null;
		};
	}

	public static bool IsInstalled()
	{
		try
		{
			AssemblyLoadContext.Default.LoadFromAssemblyName(new AssemblyName("Microsoft.Kinect"));
			return true;
		}
		catch (FileNotFoundException)
		{
			return false;
		}
	}
}
