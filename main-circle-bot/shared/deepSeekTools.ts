export const deepSeekToolDescriptions = [
  { name: 'deepseek_search', description: 'Search the web (text, supports site:, -site: and quoted phrases) or find images by text (text_to_image) or image (image_to_image). Use image.ref (r_…) to view or send a result. Each result’s url opens the source page. Compare image.phash across results and searches. Identical or very similar 64-bit perceptual hashes (few differing bits) very likely indicate the same picture, even at different URLs. Prefer distinct pictures.' },
  { name: 'deepseek_fetch', description: 'Read the main text of a web page.' },
  { name: 'deepseek_ocr', description: 'Extract text or layout from images, PDF or Office files.' },
  { name: 'deepseek_view_image', description: 'Inspect a deepseek_search result by image.ref before describing or selecting it. Request the original for fine detail.' },
] as const
