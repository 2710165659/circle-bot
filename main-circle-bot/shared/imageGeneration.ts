export interface ImageSettings {
  baseUrl: string
  model: string
  size: string
  quality: string
  hasApiKey: boolean
}

export const defaultImageSettings: ImageSettings = {
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-image-2.6-sunburst',
  size: '',
  quality: '',
  hasApiKey: false,
}

export type ImageDraft = Omit<ImageSettings, 'hasApiKey'> & { apiKey: string }
