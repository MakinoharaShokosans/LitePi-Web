import { BlueprintModal } from "../../primitives/index.ts";
import styles from "./ImagePreview.module.css";

export function ImagePreview({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
	return (
		<BlueprintModal open onClose={onClose} title={name} codeTag="IMAGE" maxWidth={1100}>
			<div className={styles.stage}>
				<img src={src} alt={name} className={styles.image} />
			</div>
		</BlueprintModal>
	);
}
