const { getDb } = require('./_lib/db');
const { rowToProduct } = require('./_lib/row-to-product');
const { slugify } = require('./_lib/product-page');

// Public: GET /sitemap.xml — built live from Turso so new products appear
// without a deploy. Cached at the CDN for an hour.
exports.handler = async (event) => {
  if (event.httpMethod !== 'GET' && event.httpMethod !== 'HEAD') {
    return { statusCode: 405, body: 'Method not allowed' };
  }
  try {
    const db = getDb();
    const res = await db.execute('SELECT * FROM products ORDER BY sort_order');
    const products = res.rows.map(rowToProduct);
    const today = new Date().toISOString().split('T')[0];

    const staticUrls = [
      { loc: 'https://www.hamanulan.com/', freq: 'weekly', pri: '1.0' },
      { loc: 'https://www.hamanulan.com/pages/privacy-policy.html', freq: 'yearly', pri: '0.3' },
      { loc: 'https://www.hamanulan.com/pages/terms-of-service.html', freq: 'yearly', pri: '0.3' },
      { loc: 'https://www.hamanulan.com/pages/accessibility.html', freq: 'yearly', pri: '0.3' },
    ];
    const entries = [
      ...staticUrls,
      ...products
        .map((p) => slugify(p.title))
        .filter(Boolean)
        .map((slug) => ({
          loc: `https://www.hamanulan.com/products/${encodeURI(slug)}/`,
          freq: 'monthly',
          pri: '0.8',
        })),
    ]
      .map((u) => `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${u.freq}</changefreq>\n    <priority>${u.pri}</priority>\n  </url>`)
      .join('\n');

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
      },
      body: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>`,
    };
  } catch (e) {
    return { statusCode: 500, body: 'Error: ' + e.message };
  }
};
