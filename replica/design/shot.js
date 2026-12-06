const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const [theme, file] of [['light','preview-claro.png'],['dark','preview-escuro.png']]) {
    const p = await b.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
    await p.goto('file://' + process.cwd() + '/preview.html');
    await p.evaluate(t => document.documentElement.setAttribute('data-theme', t), theme);
    await p.screenshot({ path: file, fullPage: true });
    await p.close();
  }
  await b.close();
})();
