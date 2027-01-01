// Draw the validated coordinates with the same scale and color key in every column.
export function figure(layouts) {
  const palette = ['#86efcf', '#5bc8e3', '#90a9ff', '#c2a0fa', '#f3ae81'];
  const columns = ['SpriteCrate', 'Free Texture Packer Core', 'maxrects-packer'];
  const width = 324;
  const scale = width / 1536;
  const groups = Object.values(layouts).map((pages, i) => {
    if (pages.length !== 1) throw new Error('The example must fit on one page');
    const page = pages[0];
    const boxes = page.rects.map(({ id, x, y, w, h }) => {
      const index = Number.parseInt(id, 10);
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${palette[index % 5]}" stroke="#131e32" stroke-width="6"/><text x="${x + w / 2}" y="${y + h / 2 + 18}" font-size="53" fill="#152743" text-anchor="middle">${index + 1}</text>`;
    });
    return `<g transform="translate(${26 + i * 354} 0)">
    <text y="37" fill="#f8fafc" font-weight="bold" font-size="21">${columns[i]}</text>
    <text y="64" fill="#b8cae4" font-size="17">${page.width} × ${page.height} px</text>
    <g transform="translate(0 86) scale(${scale})">
      <rect width="${page.width}" height="${page.height}" fill="#34445b"/>
      ${boxes.join('\n      ')}
    </g></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1084" height="382" viewBox="0 0 1084 382" font-family="Arial, sans-serif">
  <title>Animation 2: the same 25 rectangles packed by three engines at the same scale</title>
  <rect width="1084" height="382" rx="15" fill="#131e32"/>
  ${groups.join('\n  ')}
</svg>\n`;
}
