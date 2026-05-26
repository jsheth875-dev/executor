import { createServerFn } from "@tanstack/react-start";

type LocalOcrInput = {
  imageBase64: string;
};

const WINDOWS_OCR_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$ImagePath = $args[0]",
  "",
  "Add-Type -AssemblyName System.Runtime.WindowsRuntime",
  "[Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime] | Out-Null",
  "[Windows.Storage.FileAccessMode, Windows.Storage, ContentType = WindowsRuntime] | Out-Null",
  "[Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null",
  "[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null",
  "[Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime] | Out-Null",
  "[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null",
  "",
  "$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {",
  "  $_.Name -eq 'AsTask' -and",
  "  $_.GetParameters().Count -eq 1 -and",
  "  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'",
  "})[0]",
  "",
  "function Await($operation, [Type]$resultType) {",
  "  $asTask = $asTaskGeneric.MakeGenericMethod($resultType)",
  "  $task = $asTask.Invoke($null, @($operation))",
  "  $task.Wait()",
  "  if ($task.IsFaulted) { throw $task.Exception.InnerException }",
  "  return $task.Result",
  "}",
  "",
  "$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()",
  "if ($null -eq $engine) {",
  "  throw 'Windows OCR engine is not available.'",
  "}",
  "",
  "$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImagePath)) ([Windows.Storage.StorageFile])",
  "$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])",
  "$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])",
  "$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])",
  "$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])",
  "",
  "$lines = @()",
  "foreach ($line in $result.Lines) {",
  "  $words = @()",
  "  foreach ($word in $line.Words) {",
  "    $words += $word.Text",
  "  }",
  "  if ($words.Count -gt 0) {",
  "    $lines += ($words -join ' ')",
  "  }",
  "}",
  "",
  "Write-Output ($lines -join [Environment]::NewLine)",
].join("\n");

function imageExtension(mimeType: string | null) {
  if (mimeType?.includes("png")) return "png";
  if (mimeType?.includes("bmp")) return "bmp";
  return "jpg";
}

function parseImageDataUrl(imageBase64: string) {
  const match = imageBase64.match(/^data:([^;,]+);base64,(.+)$/);
  return {
    mimeType: match?.[1] ?? null,
    base64: match?.[2] ?? imageBase64,
  };
}

export const scanLocalImageText = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => data as LocalOcrInput)
  .handler(async ({ data }) => {
    if (!data.imageBase64) throw new Error("Document image is required for local OCR.");
    if (typeof process !== "undefined" && process.platform !== "win32") {
      throw new Error("Local Windows OCR is only available on this Windows localhost.");
    }

    const [{ writeFile, rm }, { execFile }, { randomUUID }, { tmpdir }, { join }] = await Promise.all([
      import("node:fs/promises"),
      import("node:child_process"),
      import("node:crypto"),
      import("node:os"),
      import("node:path"),
    ]);
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);
    const parsed = parseImageDataUrl(data.imageBase64);
    const tempPath = join(tmpdir(), `smarthomeloan-ocr-${randomUUID()}.${imageExtension(parsed.mimeType)}`);

    try {
      await writeFile(tempPath, Buffer.from(parsed.base64, "base64"));
      const { stdout } = await execFileAsync(
        "powershell.exe",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", WINDOWS_OCR_SCRIPT, tempPath],
        {
          timeout: 30000,
          maxBuffer: 1024 * 1024,
          windowsHide: true,
        },
      );
      return { text: stdout.replace(/\r\n/g, "\n").trim() };
    } finally {
      await rm(tempPath, { force: true });
    }
  });
