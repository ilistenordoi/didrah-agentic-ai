import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const fontFiles = new Map([
  ['300', 'IRANSansWeb_Light.woff2'],
  ['400', 'IRANSansWeb.woff2'],
  ['500', 'IRANSansWeb_Medium.woff2'],
  ['700', 'IRANSansWeb_Bold.woff2'],
  ['900', 'IRANSansWeb_Black.woff2'],
]);

export async function GET(_request: Request, { params }: RouteContext<'/local-fonts/[weight]'>) {
  const { weight } = await params;
  const filename = fontFiles.get(weight);
  if (!filename || (process.env.NODE_ENV !== 'development' && process.env.DIDRAH_LOCAL_FONTS !== 'true')) {
    return new Response(null, { status: 404 });
  }

  try {
    const bytes = await readFile(join(process.cwd(), 'app', 'fonts', filename));
    return new Response(new Uint8Array(bytes), {
      headers: { 'Content-Type': 'font/woff2', 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return new Response(null, { status: 404 });
    }
    throw error;
  }
}
