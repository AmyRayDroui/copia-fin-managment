import { getDocumentAsync } from 'expo-document-picker';
import { File } from 'expo-file-system';

export interface PickedStatement {
  /** As it was called where it was chosen; `file` may have another name. */
  name: string;
  file: File;
  /** Deletes the app's copy: a bank statement should not stay behind in its cache. */
  discard(): void;
}

/**
 * The phone's file picker. Null when nothing was chosen. Any type can be: file apps often do not
 * know what a .csv is and would grey it out, and the form checks the name and size anyway.
 */
export async function pickStatement(): Promise<PickedStatement | null> {
  const { assets } = await getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
  });
  const asset = assets?.[0];
  if (!asset) return null;
  // Expo's `fetch` can send this `File`, but not React Native's `{ uri }` parts.
  const file = new File(asset.uri);
  return {
    name: asset.name,
    file,
    discard: () => {
      if (file.exists) file.delete();
    },
  };
}
