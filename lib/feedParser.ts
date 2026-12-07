import { hashStringId } from '@/lib/formatters';
import { isYouTubeHost } from '@/modules/youtube/policies/youtubePolicyGuard';

export interface ParsedFeedEpisode {
  id: string;
  title: string;
  enclosureUrl: string;
  mimeType: string;
  lengthBytes?: number;
}

export interface ParsedFeedResult {
  title: string;
  author: string;
  artworkUrl?: string;
  episodes: ParsedFeedEpisode[];
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function extractTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(re);
  return match ? decodeXmlEntities(match[1]) : '';
}

function isPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '::1' ||
    host === '[::1]'
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ipv4Match) {
    const [, aStr, bStr] = ipv4Match;
    const a = Number(aStr);
    const b = Number(bStr);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  }
  return false;
}

export function parseFeedXml(xml: string, feedUrl: URL): ParsedFeedResult {
  const channelMatch = xml.match(/<channel[^>]*>([\s\S]*?)<\/channel>/i);
  const rootBlock = channelMatch ? channelMatch[1] : xml;

  const firstItemIdx = rootBlock.search(/<(?:item|entry)[\s>]/i);
  const headerBlock = firstItemIdx !== -1 ? rootBlock.slice(0, firstItemIdx) : rootBlock;

  const feedTitle = extractTag(headerBlock, 'title') || feedUrl.hostname;
  const author =
    extractTag(headerBlock, 'itunes:author') ||
    extractTag(headerBlock, 'author') ||
    feedUrl.hostname;

  const imgMatch =
    headerBlock.match(/<itunes:image[^>]+href=["']([^"']+)["']/i) ||
    headerBlock.match(/<image[^>]*>[\s\S]*?<url[^>]*>([^<]+)<\/url>/i);
  const artworkUrl = imgMatch ? decodeXmlEntities(imgMatch[1]) : undefined;

  const rssItems = rootBlock.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  const atomEntries = rssItems.length === 0 ? (xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? []) : [];
  const rawItems = rssItems.length > 0 ? rssItems : atomEntries;

  const episodes = rawItems
    .slice(0, 25)
    .map((itemXml, index) => {
      const encMatch =
        itemXml.match(/<enclosure\b([^>]+)>/i) ||
        itemXml.match(/<link\b([^>]*rel=["']enclosure["'][^>]*)>/i);
      if (!encMatch) return null;
      const attrs = encMatch[1];
      const urlMatch =
        attrs.match(/url=["']([^"']+)["']/i) ||
        attrs.match(/href=["']([^"']+)["']/i);
      if (!urlMatch) return null;

      const rawEncUrl = decodeXmlEntities(urlMatch[1]);
      try {
        const parsedEnc = new URL(rawEncUrl);
        if (parsedEnc.protocol !== 'https:' && parsedEnc.protocol !== 'http:') return null;
        if (isYouTubeHost(parsedEnc.hostname)) return null;
        if (isPrivateHostname(parsedEnc.hostname)) return null;
      } catch {
        return null;
      }

      const typeMatch = attrs.match(/type=["']([^"']+)["']/i);
      const lenMatch = attrs.match(/length=["'](\d+)["']/i);
      const title = extractTag(itemXml, 'title') || `Episode ${index + 1}`;
      const guid =
        extractTag(itemXml, 'guid') ||
        extractTag(itemXml, 'id') ||
        `ep_${hashStringId(rawEncUrl)}`;

      return {
        id: guid,
        title,
        enclosureUrl: rawEncUrl,
        mimeType: typeMatch ? typeMatch[1] : 'audio/mpeg',
        lengthBytes: lenMatch ? Number(lenMatch[1]) : undefined,
      };
    })
    .filter((ep): ep is NonNullable<typeof ep> => ep !== null);

  return {
    title: feedTitle,
    author,
    artworkUrl,
    episodes,
  };
}
