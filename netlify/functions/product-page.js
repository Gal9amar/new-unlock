const { getDb } = require('./_lib/db');
const { rowToProduct } = require('./_lib/row-to-product');
const { slugify, buildHTML } = require('./_lib/product-page');

// Public: GET /products/<slug>/ — renders the product page live from Turso.
// Replaces the SSG static pages: product edits in the admin panel are visible
// immediately, with no Netlify deploy (and no deploy credits) per change.
// CDN caches each page for 5 minutes; stale copies may serve for a day while
// revalidating, so visitors and Google always get a fast full HTML page.
exports.handler = async (event) => {
  if (event.httpMethod !== 'GET' && event.httpMethod !== 'HEAD') {
    return { statusCode: 405, body: 'Method not allowed' };
  }

  const slug = decodeURIComponent(
    (event.queryStringParameters && event.queryStringParameters.slug) ||
    event.path.replace(/^\/products\//, '').replace(/\/$/, '')
  );

  try {
    const db = getDb();
    const res = await db.execute('SELECT * FROM products ORDER BY sort_order');
    const products = res.rows.map(rowToProduct);
    const product = products.find((p) => slugify(p.title) === slug);

    if (!product) {
      return {
        statusCode: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
        body: '<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>המוצר לא נמצא | UNLOCK</title></head><body><h1>המוצר לא נמצא</h1><p><a href="/index.html#products">חזרה לכל המוצרים</a></p></body></html>',
      };
    }

    const related = products
      .filter((p) => p.brand === product.brand && p.title !== product.title)
      .slice(0, 3);

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400',
      },
      body: buildHTML(product, related, slug),
    };
  } catch (e) {
    return { statusCode: 500, body: 'Error: ' + e.message };
  }
};
