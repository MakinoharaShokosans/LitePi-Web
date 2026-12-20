export function requestDesktopNotificationPermission(): void {
	if (typeof Notification === "undefined" || Notification.permission !== "default") return;
	void Notification.requestPermission();
}

export function notifyCompletedTurn(title: string, session?: string): void {
	if (typeof Notification === "undefined" || Notification.permission !== "granted" || !document.hidden) return;
	new Notification(`${title} 对话已完成一轮`, {
		body: "任务已完成",
		...(session === undefined ? {} : { tag: session }),
	});
}
