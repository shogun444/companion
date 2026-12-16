param(
  [string]$SourcePath = "C:\Users\sayan\.gemini\antigravity\brain\5250db61-460d-4843-a8a5-75ec2a17388a\.user_uploaded\media_1797400951928_7fbcf673.jpg",
  [string]$OutPath = "C:\Users\sayan\smart-inbox\public\images\winter-village-dither.png"
)

$ErrorActionPreference = "Stop"
if (-not (Test-Path $SourcePath)) {
  throw "Source image not found: $SourcePath"
}

$outDir = Split-Path -Parent $OutPath
if (-not (Test-Path $outDir)) {
  New-Item -ItemType Directory -Force -Path $outDir | Out-Null
}

Add-Type -AssemblyName System.Drawing

$code = @"
using System;
using System.Drawing;
using System.Drawing.Imaging;

public static class BayerDitherBuilder {
  private static readonly int[,] BAYER_8X8 = new int[8, 8] {
    { 0, 32, 8, 40, 2, 34, 10, 42 },
    { 48, 16, 56, 24, 50, 18, 58, 26 },
    { 12, 44, 4, 36, 14, 46, 6, 38 },
    { 60, 28, 52, 20, 62, 30, 54, 22 },
    { 3, 35, 11, 43, 1, 33, 9, 41 },
    { 51, 19, 59, 27, 49, 17, 57, 25 },
    { 15, 47, 7, 39, 13, 45, 5, 37 },
    { 63, 31, 55, 23, 61, 29, 53, 21 }
  };

  private static double Clamp01(double v) {
    return v < 0.0 ? 0.0 : (v > 1.0 ? 1.0 : v);
  }

  private static double Smoothstep(double e0, double e1, double x) {
    double t = Clamp01((x - e0) / (e1 - e0));
    return t * t * (3.0 - 2.0 * t);
  }

  private static void SampleBilinear(
    byte[] srcBytes, int sw, int sh, int sStride,
    double nx, double ny, out double r, out double g, out double b
  ) {
    double fx = Clamp01(nx) * (sw - 1);
    double fy = Clamp01(ny) * (sh - 1);
    int x0 = (int)Math.Floor(fx);
    int y0 = (int)Math.Floor(fy);
    int x1 = Math.Min(sw - 1, x0 + 1);
    int y1 = Math.Min(sh - 1, y0 + 1);
    double tx = fx - x0;
    double ty = fy - y0;

    int i00 = y0 * sStride + x0 * 4;
    int i10 = y0 * sStride + x1 * 4;
    int i01 = y1 * sStride + x0 * 4;
    int i11 = y1 * sStride + x1 * 4;

    double w00 = (1 - tx) * (1 - ty);
    double w10 = tx * (1 - ty);
    double w01 = (1 - tx) * ty;
    double w11 = tx * ty;

    b = srcBytes[i00] * w00 + srcBytes[i10] * w10 + srcBytes[i01] * w01 + srcBytes[i11] * w11;
    g = srcBytes[i00 + 1] * w00 + srcBytes[i10 + 1] * w10 + srcBytes[i01 + 1] * w01 + srcBytes[i11 + 1] * w11;
    r = srcBytes[i00 + 2] * w00 + srcBytes[i10 + 2] * w10 + srcBytes[i01 + 2] * w01 + srcBytes[i11 + 2] * w11;
  }

  public static void Build(string srcPath, string outPath) {
    const int W = 860;
    const int H = 330;

    using (Bitmap raw = new Bitmap(srcPath))
    using (Bitmap src = new Bitmap(raw.Width, raw.Height, PixelFormat.Format32bppArgb)) {
      using (Graphics g = Graphics.FromImage(src)) {
        g.DrawImage(raw, 0, 0, raw.Width, raw.Height);
      }

      int sw = src.Width;
      int sh = src.Height;
      BitmapData sData = src.LockBits(new Rectangle(0, 0, sw, sh), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
      byte[] sBytes = new byte[Math.Abs(sData.Stride) * sh];
      System.Runtime.InteropServices.Marshal.Copy(sData.Scan0, sBytes, 0, sBytes.Length);
      src.UnlockBits(sData);

      using (Bitmap dst = new Bitmap(W, H, PixelFormat.Format32bppArgb)) {
        BitmapData dData = dst.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
        int dStride = Math.Abs(dData.Stride);
        byte[] dBytes = new byte[dStride * H];

        for (int y = 0; y < H; y++) {
          double v = (double)y / (H - 1);
          double edgeY = Smoothstep(0.0, 0.08, v) * Smoothstep(1.0, 0.72, v);
          if (edgeY <= 0.01) continue;

          for (int x = 0; x < W; x++) {
            double u = (double)x / (W - 1);
            double edgeX = Smoothstep(0.0, 0.10, u) * Smoothstep(1.0, 0.90, u);
            if (edgeX <= 0.01) continue;

            // Compose panoramic continuous crop from distinct horizontal/vertical regions of source image:
            // Center shows upper mountain peaks & valley horizon; left & right wings crossfade seamlessly
            // into the real left chalet/pines and right double-chalet/pines from the source village artwork.
            double cR, cG, cB;
            SampleBilinear(sBytes, sw, sh, Math.Abs(sData.Stride), 0.14 + u * 0.72, 0.03 + v * 0.56, out cR, out cG, out cB);

            double lR, lG, lB;
            double lu = Clamp01(u / 0.44);
            SampleBilinear(sBytes, sw, sh, Math.Abs(sData.Stride), 0.02 + lu * 0.50, 0.14 + v * 0.64, out lR, out lG, out lB);

            double rR, rG, rB;
            double ru = Clamp01((u - 0.56) / 0.44);
            SampleBilinear(sBytes, sw, sh, Math.Abs(sData.Stride), 0.46 + ru * 0.52, 0.12 + v * 0.62, out rR, out rG, out rB);

            double leftMix = (1.0 - Smoothstep(0.18, 0.44, u)) * Smoothstep(0.18, 0.46, v);
            double rightMix = Smoothstep(0.56, 0.82, u) * Smoothstep(0.16, 0.44, v);
            double centerWeight = Math.Max(0.0, 1.0 - leftMix - rightMix);
            double sumW = centerWeight + leftMix + rightMix;

            double r = (cR * centerWeight + lR * leftMix + rR * rightMix) / sumW;
            double g = (cG * centerWeight + lG * leftMix + rG * rightMix) / sumW;
            double b = (cB * centerWeight + lB * leftMix + rB * rightMix) / sumW;

            bool isWarmWindow = (r - b > 38.0) && (r > 165.0) && (g > 105.0);
            double lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255.0;

            // Keep mountain silhouettes visible in upper backdrop while keeping center behind heading/composer quiet
            double centerDist = Math.Sqrt(Math.Pow((u - 0.5) * 1.45, 2) + Math.Pow((v - 0.62) * 1.65, 2));
            double centerQuiet = 0.24 + 0.76 * Smoothstep(0.16, 0.54, centerDist);

            double mask = edgeX * edgeY * centerQuiet;
            double bayer = (BAYER_8X8[y & 7, x & 7] + 0.5) / 64.0;

            int o = y * dStride + x * 4;
            if (isWarmWindow) {
              double winDensity = 0.62 * mask;
              if (winDensity > bayer * 0.68) {
                // Restrained #D9B88F warm cottage window pixel
                dBytes[o] = 143;
                dBytes[o + 1] = 184;
                dBytes[o + 2] = 217;
                dBytes[o + 3] = (byte)Math.Round(Clamp01(0.68 * mask) * 255.0);
              }
              continue;
            }

            // Soft low-contrast tonal inversion into #A9A5B4 monochrome Bayer dots
            double tone = Clamp01((1.0 - lum) * 1.12 - 0.10) * mask;
            if (tone > bayer * 0.72 && tone > 0.04) {
              double shade = Clamp01((1.0 - lum) * 1.1);
              byte outR = (byte)Math.Round(173.0 - shade * 22.0);
              byte outG = (byte)Math.Round(169.0 - shade * 22.0);
              byte outB = (byte)Math.Round(184.0 - shade * 20.0);
              byte outA = (byte)Math.Round(Clamp01(0.24 + tone * 0.62) * 255.0);
              dBytes[o] = outB;
              dBytes[o + 1] = outG;
              dBytes[o + 2] = outR;
              dBytes[o + 3] = outA;
            }
          }
        }

        System.Runtime.InteropServices.Marshal.Copy(dBytes, 0, dData.Scan0, dBytes.Length);
        dst.UnlockBits(dData);
        dst.Save(outPath, ImageFormat.Png);
      }
    }
  }
}
"@

Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing
[BayerDitherBuilder]::Build($SourcePath, $OutPath)
Write-Host "Generated Bayer 8x8 dithered asset: $OutPath" -ForegroundColor Green
