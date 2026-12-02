interface DocumentPictureInPicture {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>
}

interface Window {
  readonly documentPictureInPicture: DocumentPictureInPicture
}
