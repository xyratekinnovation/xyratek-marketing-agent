import { ImportView } from "@/components/import-view";
import { previewImportAction, runImportAction } from "./actions";

export default function ImportPage() {
  return <ImportView editor={{ preview: previewImportAction, run: runImportAction }} />;
}
