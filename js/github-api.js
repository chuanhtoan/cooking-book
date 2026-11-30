const GitHubService = {
	getConfig() {
		return {
			owner: localStorage.getItem('gh_owner') || '',
			repo: localStorage.getItem('gh_repo') || '',
			token: localStorage.getItem('gh_token') || '',
			branch: localStorage.getItem('gh_branch') || 'main',
		};
	},

	isAdmin() {
		const cfg = this.getConfig();
		return Boolean(cfg.owner && cfg.repo && cfg.token);
	},

	// Encode/Decode UTF-8 chuẩn cho tiếng Việt
	toBase64(str) {
		const bytes = new TextEncoder().encode(str);
		let binString = '';
		for (let i = 0; i < bytes.byteLength; i++) {
			binString += String.fromCharCode(bytes[i]);
		}
		return btoa(binString);
	},

	fromBase64(base64) {
		const binString = atob(base64.replace(/\s/g, ''));
		const bytes = new Uint8Array(binString.length);
		for (let i = 0; i < binString.length; i++) {
			bytes[i] = binString.charCodeAt(i);
		}
		return new TextDecoder().decode(bytes);
	},

	// Lấy dữ liệu mới nhất (Nếu có token thì gọi thẳng API để không bị dính cache 60s của GitHub Pages)
	async fetchData() {
		const cfg = this.getConfig();
		if (this.isAdmin()) {
			const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/data.json?ref=${cfg.branch}&t=${Date.now()}`;
			const res = await fetch(url, {
				headers: {
					Authorization: `Bearer ${cfg.token}`,
					Accept: 'application/vnd.github.v3+json',
				},
			});
			if (!res.ok) throw new Error('Không thể đọc data.json từ GitHub API. Kiểm tra lại cấu hình!');
			const fileData = await res.json();
			return {
				sha: fileData.sha,
				content: JSON.parse(this.fromBase64(fileData.content)),
			};
		} else {
			// Chế độ khách xem
			const res = await fetch(`./data.json?t=${Date.now()}`);
			if (!res.ok) throw new Error('Không tải được dữ liệu công thức.');
			return {
				sha: null,
				content: await res.json(),
			};
		}
	},

	// Lưu toàn bộ object data.json lên GitHub
	async saveData(newDataObj, commitMessage = 'Update kitchen data') {
		const cfg = this.getConfig();
		if (!this.isAdmin()) throw new Error('Chưa cấu hình GitHub Token!');

		// Luôn lấy SHA mới nhất trước khi ghi để tránh xung đột
		const current = await this.fetchData();
		const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/data.json`;

		const res = await fetch(url, {
			method: 'PUT',
			headers: {
				Authorization: `Bearer ${cfg.token}`,
				Accept: 'application/vnd.github.v3+json',
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({
				message: commitMessage,
				content: this.toBase64(JSON.stringify(newDataObj, null, 2)),
				sha: current.sha,
				branch: cfg.branch,
			}),
		});

		if (!res.ok) {
			const err = await res.json();
			throw new Error(`Lỗi lưu dữ liệu: ${err.message}`);
		}
		return await res.json();
	},

	// Nén ảnh qua Canvas (Max 1000px, JPEG 0.8) và upload lên thư mục images/
	async uploadImage(file) {
		const cfg = this.getConfig();
		if (!this.isAdmin()) throw new Error('Chưa cấu hình GitHub Token!');

		const compressedBase64 = await this.compressImage(file, 1000, 0.8);
		const pureBase64 = compressedBase64.split(',')[1];
		const safeName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9.]/g, '_')}.jpg`;
		const path = `images/${safeName}`;

		const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${path}`;
		const res = await fetch(url, {
			method: 'PUT',
			headers: {
				Authorization: `Bearer ${cfg.token}`,
				Accept: 'application/vnd.github.v3+json',
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({
				message: `Upload image ${safeName}`,
				content: pureBase64,
				branch: cfg.branch,
			}),
		});

		if (!res.ok) throw new Error(`Lỗi upload ảnh ${file.name}`);

		// Trả về raw URL để hiển thị ngay lập tức mà không cần đợi GitHub Pages build
		return `https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${cfg.branch}/${path}`;
	},

	// Xóa một file ảnh khỏi repo GitHub (chỉ xóa ảnh được host trên repo của mình)
	async deleteImage(imageUrl) {
		const cfg = this.getConfig();
		if (!this.isAdmin()) return;

		// Chỉ xóa ảnh thuộc repo hiện tại (raw.githubusercontent.com)
		const pattern = new RegExp(
			`raw\\.githubusercontent\\.com/${cfg.owner}/${cfg.repo}/${cfg.branch}/(.+)`
		);
		const match = imageUrl.match(pattern);
		if (!match) return; // Ảnh ngoài (external), bỏ qua

		const path = match[1];
		const apiUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${path}`;

		// Lấy SHA hiện tại của file
		const shaRes = await fetch(apiUrl, {
			headers: {
				Authorization: `Bearer ${cfg.token}`,
				Accept: 'application/vnd.github.v3+json',
			},
		});
		if (!shaRes.ok) return; // File có thể đã bị xóa trước đó

		const fileData = await shaRes.json();

		await fetch(apiUrl, {
			method: 'DELETE',
			headers: {
				Authorization: `Bearer ${cfg.token}`,
				Accept: 'application/vnd.github.v3+json',
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({
				message: `Delete image ${path}`,
				sha: fileData.sha,
				branch: cfg.branch,
			}),
		});
	},

	compressImage(file, maxWidth, quality) {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.readAsDataURL(file);
			reader.onload = (event) => {
				const img = new Image();
				img.src = event.target.result;
				img.onload = () => {
					const canvas = document.createElement('canvas');
					let width = img.width;
					let height = img.height;

					if (width > maxWidth) {
						height = Math.round((height * maxWidth) / width);
						width = maxWidth;
					}

					canvas.width = width;
					canvas.height = height;
					const ctx = canvas.getContext('2d');
					ctx.drawImage(img, 0, 0, width, height);
					resolve(canvas.toDataURL('image/jpeg', quality));
				};
				img.onerror = reject;
			};
			reader.onerror = reject;
		});
	},
};
