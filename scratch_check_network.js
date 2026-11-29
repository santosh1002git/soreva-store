const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  const page = await browser.newPage();
  
  page.on('response', resp => {
    const url = resp.url();
    if (url.includes('.jpg') || url.includes('.png') || url.includes('.webp') || url.includes('image')) {
      console.log();
    }
  });

  try {
    await page.goto('https://czmakers.com/category/finger-rings', { waitUntil: 'networkidle2', timeout: 20000 });
  } catch (e) {
    console.log('Nav error:', e.message);
  }
  await browser.close();
})();
