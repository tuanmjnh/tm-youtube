import { NextResponse } from 'next/server';
import { checkVendorRuntime, isServerExtractorSupported } from '@/modules/downloader/workers/vendorRuntime';

export async function GET() {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const vendor = checkVendorRuntime();
  return NextResponse.json({
    ok: true,
    app: 'tm-youtube',
    timestamp: new Date().toISOString(),
    capabilities: {
      youtubeDataApiConfigured: Boolean(process.env.YOUTUBE_API_KEY),
    },
    runtime: {
      nodeVersion: process.version,
      nodeMajor,
      // @project516/yt-dlp-wasm's Node entry declares engines.node >= 25.
      serverExtractorSupported: isServerExtractorSupported(),
      vendorRuntimeAvailable: vendor.available,
      missingVendorFiles: vendor.missing,
    },
  });
}
