// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/app/lib/getProductsData', () => ({ getProductsData: vi.fn() }));
vi.mock('@/app/lib/companyInfo', () => ({ getCompanyInfo: vi.fn() }));

import ProductsJsonLd from '@/app/components/ProductsJsonLd';
import { getProductsData } from '@/app/lib/getProductsData';
import { getCompanyInfo } from '@/app/lib/companyInfo';
import { SITE_URL } from '@/app/lib/site';

// The component returns a fragment of <script> tags whose payload is a JSON
// string; pull those strings out rather than rendering to a DOM.
async function renderedJsonLd(): Promise<string[]> {
  const element: any = await (ProductsJsonLd as any)();
  const scripts = element.props.children.flat().filter(Boolean);
  return scripts
    .filter((s: any) => s && s.props?.dangerouslySetInnerHTML)
    .map((s: any) => s.props.dangerouslySetInnerHTML.__html);
}

const product = (id: string) => ({
  id,
  title_en: `Tester ${id}`,
  title_th: '',
  title_zh: '',
  desc_en: 'desc',
  image: '/images/x.png',
});

describe('ProductsJsonLd — ItemList URLs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCompanyInfo).mockResolvedValue({
      email: 'info@example.com',
      profile: {
        phone: '021234567',
        addressStreet: 'ถนนทดสอบ',
        addressLocality: 'เขตทดสอบ',
        addressRegion: 'กรุงเทพมหานคร',
        addressPostalCode: '10000',
        addressCountry: 'TH',
      },
    } as any);
  });

  it('never points a structured-data item at the noindex gateway', async () => {
    // /showcase/product/{id} sets robots: noindex. Naming it here would tell
    // Google "this item lives at a URL you may not index" — a contradiction that
    // wastes the only crawlable channel these products have. This is the exact
    // regression to catch: restoring that fallback looks harmless in a diff.
    vi.mocked(getProductsData).mockResolvedValue({
      products: [product('p-with'), product('p-without')],
      categories: [],
      contentIdByProduct: { 'p-with': 'c-1' },
    } as any);

    const payloads = await renderedJsonLd();
    const itemList = payloads.map((p) => JSON.parse(p)).find((j) => j['@type'] === 'ItemList');

    expect(itemList).toBeDefined();
    expect(JSON.stringify(itemList)).not.toContain('/showcase/product/');
  });

  it('keeps a product that has no content page, minus the url', async () => {
    // Dropping the product entirely would lose the only structured-data record
    // of it; `url` is optional on a Thing, so the name/description/image stay.
    vi.mocked(getProductsData).mockResolvedValue({
      products: [product('p-with'), product('p-without')],
      categories: [],
      contentIdByProduct: { 'p-with': 'c-1' },
    } as any);

    const payloads = await renderedJsonLd();
    const itemList: any = payloads
      .map((p) => JSON.parse(p))
      .find((j) => j['@type'] === 'ItemList');

    expect(itemList.itemListElement).toHaveLength(2);
    const [withContent, withoutContent] = itemList.itemListElement;
    expect(withContent.item.url).toBe(`${SITE_URL}/showcase/c-1`);
    expect(withoutContent.item.url).toBeUndefined();
    expect(withoutContent.item.name).toBe('Tester p-without');
  });

  it('emits items without urls when no product has a content page', async () => {
    // Also what a failed content read looks like: getProductsData degrades to
    // an empty map (tested there). It must not put gateway URLs back in.
    vi.mocked(getProductsData).mockResolvedValue({
      products: [product('p-1')],
      categories: [],
      contentIdByProduct: {},
    } as any);

    const payloads = await renderedJsonLd();
    expect(payloads.join(' ')).not.toContain('/showcase/product/');
  });
});

// Google reads these names. A title is rich text with one paragraph per line, and
// the tags used to be cut out with nothing in their place, so two lines ran into
// one word: "MitutoyoThickness Gages".
describe('ProductsJsonLd — names are read the way a person reads them', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCompanyInfo).mockResolvedValue({
      email: 'info@example.com',
      profile: { phone: '021234567', addressStreet: '', addressLocality: '', addressRegion: '', addressPostalCode: '', addressCountry: 'TH' },
    } as never);
  });

  it('joins the lines of a name, an alternate name and a description with a space, and decodes entities', async () => {
    vi.mocked(getProductsData).mockResolvedValue({
      products: [
        {
          id: 'p1',
          title_en: '<p>Mitutoyo</p><p>Thickness Gages</p>',
          title_th: '<p>Mitutoyo</p><p>เครื่องวัดความหนา &amp; ฟิล์ม</p>',
          title_zh: '<p>三丰</p><p>测厚仪</p>',
          desc_en: '<p>Measures film.</p><p>Digital display.</p>',
          image: '/images/x.png',
        },
      ],
      categories: [],
      contentIdByProduct: {},
    } as never);

    const payloads = await renderedJsonLd();
    const itemList = payloads.map((p) => JSON.parse(p)).find((j) => j['@type'] === 'ItemList') as {
      itemListElement: { item: { name: string; alternateName: string[]; description: string } }[];
    };
    const [{ item }] = itemList.itemListElement;
    expect(item.name).toBe('Mitutoyo Thickness Gages');
    expect(item.alternateName).toEqual(['Mitutoyo เครื่องวัดความหนา & ฟิล์ม', '三丰 测厚仪']);
    expect(item.description).toBe('Measures film. Digital display.');
  });
});

// A service-area business: customers never come to the premises — the
// equipment is delivered and serviced at theirs, anywhere in Thailand. Its
// Google Business Profile hides the address; this markup must agree.
describe('ProductsJsonLd — Organization location', () => {
  const company = () => ({
    email: 'info@example.com',
    profile: {
      phone: '021234567',
      addressStreet: '93 ซอยงามวงศ์วาน 6',
      addressLocality: 'บางเขน',
      addressRegion: 'นนทบุรี',
      addressPostalCode: '11000',
      addressCountry: 'TH',
    },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getProductsData).mockResolvedValue({ products: [], categories: [], contentIdByProduct: {} } as never);
  });

  const organization = async () =>
    (await renderedJsonLd()).map((p) => JSON.parse(p)).find((j) => j['@id']?.endsWith('#organization'));

  it('is a LocalBusiness serving all of Thailand — not a Store, and no map to the door', async () => {
    vi.mocked(getCompanyInfo).mockResolvedValue(company() as never);
    const org = await organization();
    expect(org['@type']).toEqual(['Organization', 'LocalBusiness']);
    expect(org['@type']).not.toContain('Store');
    expect(org).not.toHaveProperty('hasMap');
    expect(org.areaServed).toBe('TH');
  });

  it('still carries the company address — it is on every quotation and invoice', async () => {
    vi.mocked(getCompanyInfo).mockResolvedValue(company() as never);
    expect((await organization()).address).toMatchObject({
      '@type': 'PostalAddress',
      addressLocality: 'บางเขน',
      addressRegion: 'นนทบุรี',
      postalCode: '11000',
      addressCountry: 'TH',
    });
  });

  it('states the business hours: Monday to Friday, 08:30 to 17:00', async () => {
    vi.mocked(getCompanyInfo).mockResolvedValue(company() as never);
    const org = (await renderedJsonLd()).map((p) => JSON.parse(p)).find((j) => j['@id']?.endsWith('#organization'));
    expect(org.openingHoursSpecification).toEqual([
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
        opens: '08:30',
        closes: '17:00',
      },
    ]);
  });

});
