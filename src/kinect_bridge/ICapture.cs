using System;

internal interface ICapture : IDisposable
{
	string Name { get; }

	Reading? Read(bool includeColor);
}
