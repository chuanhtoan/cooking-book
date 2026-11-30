let appData = { ingredients: [], recipes: [] };
let currentCategory = 'all';
let editingImages = []; // Lưu danh sách URL ảnh hiện tại khi sửa công thức
let removedImages = []; // Lưu danh sách URL ảnh đã bị xóa khi sửa, để clean trên GitHub sau khi lưu
let lightboxImages = [];
let lightboxIndex = 0;

// Khởi chạy ứng dụng
document.addEventListener('DOMContentLoaded', async () => {
	updateAdminUI();
	await loadAllData();
});

// Đóng modal bằng phím ESC & điều hướng ảnh trong Lightbox
document.addEventListener('keydown', (e) => {
	const lightbox = document.getElementById('imageLightboxModal');
	if (lightbox && !lightbox.classList.contains('hidden')) {
		if (e.key === 'Escape') {
			closeModal('imageLightboxModal');
			return;
		}
		if (e.key === 'ArrowLeft') {
			changeLightboxImage(-1);
			return;
		}
		if (e.key === 'ArrowRight') {
			changeLightboxImage(1);
			return;
		}
	}
	if (e.key !== 'Escape') return;
	const modals = ['detailModal', 'formModal', 'ingredientModal', 'settingsModal'];
	for (const id of modals) {
		const el = document.getElementById(id);
		if (el && !el.classList.contains('hidden')) {
			closeModal(id);
			break;
		}
	}
});

function showLoading(text = 'Đang xử lý...') {
	document.getElementById('loadingText').innerText = text;
	document.getElementById('loadingOverlay').classList.remove('hidden');
	document.getElementById('loadingOverlay').classList.add('flex');
}

function hideLoading() {
	document.getElementById('loadingOverlay').classList.add('hidden');
	document.getElementById('loadingOverlay').classList.remove('flex');
}

function updateAdminUI() {
	const isAdmin = GitHubService.isAdmin();
	document.getElementById('adminBadge').classList.toggle('hidden', !isAdmin);
	document.querySelectorAll('.admin-only').forEach((el) => {
		el.classList.toggle('hidden', !isAdmin);
	});
}

async function loadAllData() {
	showLoading('Đang tải sổ tay...');
	try {
		const res = await GitHubService.fetchData();
		appData = res.content;
		renderRecipes();
		renderInventory();
	} catch (err) {
		alert(err.message);
	} finally {
		hideLoading();
	}
}

// --- CHUYỂN TAB ---
function switchTab(tab) {
	const isRec = tab === 'recipes';
	document.getElementById('sectionRecipes').classList.toggle('hidden', !isRec);
	document.getElementById('sectionInventory').classList.toggle('hidden', isRec);

	document.getElementById('tabRecipes').className =
		`flex-1 py-3 text-center font-semibold border-b-2 transition ${isRec ? 'border-amber-600 text-amber-700' : 'border-transparent text-stone-500'}`;
	document.getElementById('tabInventory').className =
		`flex-1 py-3 text-center font-semibold border-b-2 transition ${!isRec ? 'border-amber-600 text-amber-700' : 'border-transparent text-stone-500'}`;
}

// --- RENDER CÔNG THỨC ---
function filterCategory(cat) {
	currentCategory = cat;
	document.querySelectorAll('.cat-btn').forEach((btn) => {
		const active = btn.dataset.cat === cat;
		btn.className = active
			? 'cat-btn bg-amber-600 text-white px-4 py-1.5 rounded-full text-sm font-medium whitespace-nowrap'
			: 'cat-btn bg-white text-stone-600 border border-stone-200 px-4 py-1.5 rounded-full text-sm font-medium whitespace-nowrap';
	});
	renderRecipes();
}

// --- QUY ĐỔI ĐƠN VỊ ---
// Hệ số quy về đơn vị cơ sở: ml (thể tích) và gram (khối lượng)
const UNIT_FACTORS = {
	// Thể tích → ml
	ml: 1,
	milliliter: 1,
	l: 1000,
	liter: 1000,
	lít: 1000,
	tsp: 5,
	teaspoon: 5,
	tbsp: 15,
	tablespoon: 15,
	cup: 240,
	// Khối lượng → gram
	g: 1,
	gram: 1,
	gam: 1,
	kg: 1000,
	kilogram: 1000,
	lb: 453.592,
	oz: 28.3495,
};
const VOLUME_SET = new Set(['ml', 'milliliter', 'l', 'liter', 'lít', 'tsp', 'teaspoon', 'tbsp', 'tablespoon', 'cup']);
const WEIGHT_SET = new Set(['g', 'gram', 'gam', 'kg', 'kilogram', 'lb', 'oz']);

function normalizeUnit(u) {
	return String(u).trim().toLowerCase().replace(/\s+/g, '');
}
function unitType(u) {
	const n = normalizeUnit(u);
	if (VOLUME_SET.has(n)) return 'volume';
	if (WEIGHT_SET.has(n)) return 'weight';
	return null;
}
// Quy đổi amount từ fromUnit → toUnit. Trả về null nếu không quy đổi được.
function convertUnit(amount, fromUnit, toUnit) {
	const from = normalizeUnit(fromUnit);
	const to = normalizeUnit(toUnit);
	if (from === to) return Number(amount);
	const ff = UNIT_FACTORS[from],
		tf = UNIT_FACTORS[to];
	if (!ff || !tf || unitType(from) !== unitType(to)) return null;
	return (Number(amount) * ff) / tf;
}
// Kiểm tra kho có đủ không, tính quy đổi đơn vị
function hasEnoughStock(reqAmount, reqUnit, stockAmount, stockUnit) {
	const reqN = normalizeUnit(reqUnit),
		stockN = normalizeUnit(stockUnit);
	if (reqN === stockN) return Number(stockAmount) >= Number(reqAmount);
	const reqInStockUnit = convertUnit(reqAmount, reqUnit, stockUnit);
	if (reqInStockUnit !== null) return Number(stockAmount) >= reqInStockUnit;
	return Number(stockAmount) >= Number(reqAmount); // fallback: so sánh thô
}
// Lượng cần trừ theo đơn vị kho (đã quy đổi)
function getDeductAmount(reqAmount, reqUnit, stockUnit) {
	const converted = convertUnit(reqAmount, reqUnit, stockUnit);
	return converted !== null ? converted : Number(reqAmount);
}
// Format số gọn (bỏ trailing zeros)
function fmtNum(n) {
	return parseFloat(Number(n).toFixed(4)).toString();
}

function checkCanMake(recipe) {
	if (!recipe.ingredients || recipe.ingredients.length === 0) return true;
	return recipe.ingredients.every((req) => {
		if (!req.ingredientId) return true;
		const stock = appData.ingredients.find((i) => i.id === req.ingredientId);
		if (!stock) return false;
		return hasEnoughStock(req.amount, req.unit, stock.amount, stock.unit);
	});
}

function formatDuration(minutes) {
	const mins = Number(minutes);
	if (mins >= 60) {
		const h = Math.floor(mins / 60);
		const m = mins % 60;
		return m ? `${h}g ${m}p` : `${h} giờ`;
	}
	return `${mins} phút`;
}

function renderRecipes() {
	const keyword = document.getElementById('searchInput').value.toLowerCase().trim();
	const grid = document.getElementById('recipesGrid');

	const filtered = appData.recipes.filter((r) => {
		const matchCat =
			currentCategory === 'all' ||
			(currentCategory === 'can_make' && checkCanMake(r)) ||
			r.category === currentCategory;
		const matchKey =
			r.title.toLowerCase().includes(keyword) || r.ingredients.some((i) => i.name.toLowerCase().includes(keyword));
		return matchCat && matchKey;
	});

	if (filtered.length === 0) {
		grid.innerHTML = `<div class="col-span-full text-center py-12 text-stone-400">Không tìm thấy công thức nào phù hợp.</div>`;
		return;
	}

	grid.innerHTML = filtered
		.map((r) => {
			const cover =
				r.images && r.images.length > 0 ? r.images[0] : 'https://placehold.co/600x400/fef3c7/92400e?text=No+Image';
			const catLabel = r.category === 'baking' ? '🍰 Làm bánh' : '🍹 Pha chế';
			const canMake = checkCanMake(r);
			const prep = Number(r.prepTime) || 0;
			const cook = Number(r.cookTime) || 0;
			const timeHtml =
				prep > 0 || cook > 0
					? `<div class="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-stone-500 mt-1">
                        ${prep > 0 ? `<span><i class="fa-regular fa-clock mr-1"></i>Chuẩn bị: ${formatDuration(prep)}</span>` : ''}
                        ${cook > 0 ? `<span><i class="fa-solid fa-fire text-amber-500 mr-1"></i>Nấu: ${formatDuration(cook)}</span>` : ''}
                    </div>`
					: '';

			return `
        <div onclick="openDetailModal('${r.id}')" class="bg-white rounded-xl border border-stone-200 overflow-hidden shadow-sm hover:shadow-md transition cursor-pointer flex flex-col">
            <div class="relative h-44 bg-stone-100">
                <img src="${cover}" alt="${r.title}" class="w-full h-full object-cover">
                <span class="absolute top-2.5 left-2.5 bg-white/90 backdrop-blur px-2.5 py-0.5 rounded-full text-xs font-semibold text-stone-700">${catLabel}</span>
                ${r.images && r.images.length > 1 ? `<span class="absolute bottom-2 right-2 bg-black/60 text-white text-xs px-2 py-0.5 rounded-md"><i class="fa-regular fa-images mr-1"></i>${r.images.length}</span>` : ''}
            </div>
            <div class="p-4 flex-1 flex flex-col justify-between">
                <div>
                    <h3 class="font-bold text-base text-stone-800 line-clamp-1 mb-1">${r.title}</h3>
                    ${timeHtml}
                </div>
                <div class="mt-3 pt-2.5 border-t border-stone-100 flex justify-between items-center text-xs">
                    <span class="${canMake ? 'text-emerald-600 font-medium' : 'text-amber-600'}">
                        ${canMake ? '<i class="fa-solid fa-circle-check mr-1"></i>Đủ nguyên liệu' : '<i class="fa-solid fa-circle-exclamation mr-1"></i>Thiếu nguyên liệu'}
                    </span>
                    ${r.videoUrl ? '<span class="text-red-500"><i class="fa-brands fa-youtube"></i> Video</span>' : ''}
                </div>
            </div>
        </div>`;
		})
		.join('');
}

// --- CHI TIẾT MÓN & TRỪ KHO ---
function openDetailModal(id) {
	const r = appData.recipes.find((item) => item.id === id);
	if (!r) return;

	document.getElementById('detailCategory').innerText = r.category === 'baking' ? '🍰 Làm bánh' : '🍹 Pha chế';
	document.getElementById('detailTitle').innerText = r.title;

	// Thời gian chuẩn bị & nấu
	const prep = Number(r.prepTime) || 0;
	const cook = Number(r.cookTime) || 0;
	const timesBox = document.getElementById('detailTimes');
	const toggleTimeBadge = (elId, show, text) => {
		const el = document.getElementById(elId);
		el.classList.toggle('hidden', !show);
		el.classList.toggle('inline-flex', show);
		if (show) el.querySelector('span').innerText = text;
	};
	toggleTimeBadge('detailPrepTime', prep > 0, `Chuẩn bị: ${formatDuration(prep)}`);
	toggleTimeBadge('detailCookTime', cook > 0, `Nấu: ${formatDuration(cook)}`);
	toggleTimeBadge('detailTotalTime', prep > 0 && cook > 0, `Tổng: ${formatDuration(prep + cook)}`);
	timesBox.classList.toggle('hidden', prep === 0 && cook === 0);

	// Gallery ảnh
	const galleryEl = document.getElementById('detailGallery');
	if (r.images && r.images.length > 0) {
		lightboxImages = [...r.images];
		galleryEl.innerHTML = `
            <div class="flex gap-2 overflow-x-auto pb-2 snap-x">
                ${r.images.map((img, idx) => `<img src="${img}" onclick="openImageLightbox(${idx})" class="h-52 sm:h-64 rounded-xl object-cover snap-center cursor-zoom-in border border-stone-200">`).join('')}
            </div>
            <p class="text-[11px] text-stone-400 mt-1">* Vuốt ngang để xem thêm ảnh, bấm vào ảnh để phóng to.</p>
        `;
	} else {
		lightboxImages = [];
		galleryEl.innerHTML = '';
	}

	// Video (Tự động nhúng YouTube nếu là link YouTube)
	const videoEl = document.getElementById('detailVideo');
	if (r.videoUrl) {
		const ytMatch = r.videoUrl.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
		if (ytMatch) {
			videoEl.innerHTML = `<div class="aspect-video rounded-xl overflow-hidden bg-black"><iframe class="w-full h-full" src="https://www.youtube.com/embed/${ytMatch[1]}" frameborder="0" allowfullscreen></iframe></div>`;
		} else {
			videoEl.innerHTML = `<a href="${r.videoUrl}" target="_blank" class="inline-flex items-center gap-2 bg-red-50 text-red-600 px-4 py-2 rounded-lg text-sm font-medium hover:bg-red-100"><i class="fa-solid fa-play"></i>Xem video hướng dẫn</a>`;
		}
	} else {
		videoEl.innerHTML = '';
	}

	// Nguyên liệu đối chiếu kho
	document.getElementById('detailIngredients').innerHTML = r.ingredients
		.map((ing) => {
			const stock = appData.ingredients.find((s) => s.id === ing.ingredientId);
			let stockStatus = '';
			if (stock) {
				const enough = hasEnoughStock(ing.amount, ing.unit, stock.amount, stock.unit);
				const sameUnit = normalizeUnit(ing.unit) === normalizeUnit(stock.unit);
				let stockLabel = `Kho còn: ${stock.amount}${stock.unit}`;

				// Nếu khác đơn vị và quy đổi được, hiện thêm giá trị quy đổi
				if (!sameUnit) {
					const reqInStockUnit = convertUnit(ing.amount, ing.unit, stock.unit);
					if (reqInStockUnit !== null) {
						stockLabel += ` (cần ${fmtNum(reqInStockUnit)}${stock.unit})`;
					}
				}

				stockStatus = `<span class="text-xs ${enough ? 'text-emerald-600' : 'text-red-500 font-semibold'}">(${stockLabel})</span>`;
			}
			return `<li class="flex justify-between items-center border-b border-amber-100/60 pb-1">
            <span>• ${ing.name} ${stockStatus}</span>
            <span class="font-bold text-stone-800">${ing.amount} ${ing.unit}</span>
        </li>`;
		})
		.join('');

	// Các bước
	document.getElementById('detailSteps').innerHTML = r.steps
		.map((s) => `<li class="leading-relaxed">${s}</li>`)
		.join('');

	// Ghi chú
	const notesBox = document.getElementById('detailNotesBox');
	if (r.notes) {
		notesBox.classList.remove('hidden');
		document.getElementById('detailNotes').innerText = r.notes;
	} else {
		notesBox.classList.add('hidden');
	}

	// Gán sự kiện nút Admin
	document.getElementById('btnEditRecipe').onclick = () => {
		closeModal('detailModal');
		openRecipeForm(r.id);
	};
	document.getElementById('btnDeleteRecipe').onclick = () => deleteRecipe(r.id);
	document.getElementById('btnCookedThis').onclick = () => deductIngredientsForRecipe(r);

	document.getElementById('detailModal').classList.remove('hidden');
}

async function deductIngredientsForRecipe(recipe) {
	if (!confirm(`Xác nhận trừ nguyên liệu của món "${recipe.title}" khỏi kho?`)) return;

	let deductedCount = 0;
	recipe.ingredients.forEach((req) => {
		if (req.ingredientId) {
			const stock = appData.ingredients.find((s) => s.id === req.ingredientId);
			if (stock) {
				const deduct = getDeductAmount(req.amount, req.unit, stock.unit);
				stock.amount = Math.max(0, Number(stock.amount) - deduct);
				deductedCount++;
			}
		}
	});

	if (deductedCount === 0) {
		alert('Công thức này chưa liên kết nguyên liệu nào với kho!');
		return;
	}

	showLoading('Đang cập nhật kho nguyên liệu...');
	try {
		await GitHubService.saveData(appData, `Deduct stock for ${recipe.title}`);
		renderInventory();
		renderRecipes();
		openDetailModal(recipe.id); // Refresh lại modal
		alert('Đã trừ nguyên liệu khỏi kho thành công!');
	} catch (err) {
		alert(err.message);
	} finally {
		hideLoading();
	}
}

// --- FORM THÊM / SỬA CÔNG THỨC ---
function openRecipeForm(id = null) {
	document.getElementById('recipeForm').reset();
	document.getElementById('formIngredientsList').innerHTML = '';
	editingImages = [];
	removedImages = [];

	if (id) {
		const r = appData.recipes.find((item) => item.id === id);
		document.getElementById('formModalTitle').innerText = 'Sửa công thức';
		document.getElementById('recId').value = r.id;
		document.getElementById('recTitle').value = r.title;
		document.getElementById('recCategory').value = r.category;
		document.getElementById('recVideo').value = r.videoUrl || '';
		document.getElementById('recPrepTime').value = r.prepTime || '';
		document.getElementById('recCookTime').value = r.cookTime || '';
		document.getElementById('recSteps').value = r.steps.join('\n');
		document.getElementById('recNotes').value = r.notes || '';
		editingImages = [...(r.images || [])];
		r.ingredients.forEach((ing) => addIngredientRow(ing));
	} else {
		document.getElementById('formModalTitle').innerText = 'Thêm công thức mới';
		document.getElementById('recId').value = '';
		addIngredientRow();
	}

	renderExistingImagesPreview();
	document.getElementById('formModal').classList.remove('hidden');
}

function renderExistingImagesPreview() {
	const container = document.getElementById('existingImagesPreview');
	container.innerHTML = editingImages
		.map(
			(url, idx) => `
        <div class="relative group h-20 rounded-lg overflow-hidden border border-stone-200">
            <img src="${url}" class="w-full h-full object-cover">
            <button type="button" onclick="removeExistingImage(${idx})" class="absolute top-1 right-1 bg-red-600 text-white w-5 h-5 rounded-full text-xs flex items-center justify-center shadow">×</button>
        </div>
    `,
		)
		.join('');
}

function removeExistingImage(idx) {
	removedImages.push(editingImages[idx]); // Track để xóa trên GitHub sau khi lưu
	editingImages.splice(idx, 1);
	renderExistingImagesPreview();
}

function addIngredientRow(data = { ingredientId: '', name: '', amount: '', unit: 'gram' }) {
	const list = document.getElementById('formIngredientsList');
	const row = document.createElement('div');
	row.className = 'grid grid-cols-12 gap-1.5 items-center ing-row';

	const stockOptions = appData.ingredients
		.map(
			(s) =>
				`<option value="${s.id}" data-name="${s.name}" data-unit="${s.unit}" ${data.ingredientId === s.id ? 'selected' : ''}>${s.name} (Kho: ${s.amount}${s.unit})</option>`,
		)
		.join('');

	row.innerHTML = `
        <select onchange="onSelectStockIngredient(this)" class="col-span-5 border border-stone-300 rounded-lg px-2 py-1.5 text-xs bg-white ing-select">
            <option value="">-- Nhập tự do --</option>
            ${stockOptions}
        </select>
        <input type="text" placeholder="Tên NL" value="${data.name}" required class="col-span-3 border border-stone-300 rounded-lg px-2 py-1.5 text-xs ing-name">
        <input type="number" step="any" placeholder="SL" value="${data.amount}" required class="col-span-2 border border-stone-300 rounded-lg px-2 py-1.5 text-xs ing-amount">
        <input type="text" placeholder="ĐV" value="${data.unit}" required class="col-span-1 border border-stone-300 rounded-lg px-1.5 py-1.5 text-xs ing-unit">
        <button type="button" onclick="this.parentElement.remove()" class="col-span-1 text-red-500 text-center hover:bg-red-50 rounded py-1"><i class="fa-solid fa-trash-can text-xs"></i></button>
    `;
	list.appendChild(row);
}

function onSelectStockIngredient(selectEl) {
	const row = selectEl.closest('.ing-row');
	const opt = selectEl.options[selectEl.selectedIndex];
	if (opt.value) {
		row.querySelector('.ing-name').value = opt.dataset.name;
		row.querySelector('.ing-unit').value = opt.dataset.unit;
	}
}

async function handleSaveRecipe(e) {
	e.preventDefault();
	const fileInput = document.getElementById('recImageFiles');
	const files = Array.from(fileInput.files);

	if (editingImages.length + files.length > 20) {
		alert('Tổng số hình ảnh cho mỗi món tối đa 20 hình!');
		return;
	}

	showLoading('Đang xử lý và đẩy dữ liệu lên GitHub...');
	try {
		// 1. Upload các ảnh mới (nếu có)
		const uploadedUrls = [];
		for (let i = 0; i < files.length; i++) {
			showLoading(`Đang nén & upload ảnh ${i + 1}/${files.length}...`);
			const url = await GitHubService.uploadImage(files[i]);
			uploadedUrls.push(url);
		}

		// 2. Gom dữ liệu nguyên liệu
		const ingredients = Array.from(document.querySelectorAll('.ing-row')).map((row) => ({
			ingredientId: row.querySelector('.ing-select').value,
			name: row.querySelector('.ing-name').value.trim(),
			amount: Number(row.querySelector('.ing-amount').value),
			unit: row.querySelector('.ing-unit').value.trim(),
		}));

		const id = document.getElementById('recId').value;
		const prepVal = document.getElementById('recPrepTime').value;
		const cookVal = document.getElementById('recCookTime').value;
		const recipeObj = {
			id: id || 'rec_' + Date.now(),
			title: document.getElementById('recTitle').value.trim(),
			category: document.getElementById('recCategory').value,
			images: [...editingImages, ...uploadedUrls],
			videoUrl: document.getElementById('recVideo').value.trim(),
			prepTime: prepVal ? Number(prepVal) : null,
			cookTime: cookVal ? Number(cookVal) : null,
			ingredients,
			steps: document
				.getElementById('recSteps')
				.value.split('\n')
				.map((s) => s.trim())
				.filter(Boolean),
			notes: document.getElementById('recNotes').value.trim(),
		};

		if (id) {
			const idx = appData.recipes.findIndex((r) => r.id === id);
			appData.recipes[idx] = recipeObj;
		} else {
			appData.recipes.unshift(recipeObj);
		}

		showLoading('Đang lưu file data.json...');
		await GitHubService.saveData(appData, `Save recipe: ${recipeObj.title}`);

		// Xóa các ảnh đã bị bỏ khỏi GitHub (fire-and-forget, không block UI)
		if (removedImages.length > 0) {
			showLoading(`Đang dọn ${removedImages.length} ảnh cũ...`);
			for (const url of removedImages) {
				await GitHubService.deleteImage(url).catch(() => {}); // Bỏ qua lỗi nếu ảnh đã bị xóa
			}
			removedImages = [];
		}

		closeModal('formModal');
		renderRecipes();
	} catch (err) {
		alert(err.message);
	} finally {
		hideLoading();
	}
}

async function deleteRecipe(id) {
	if (!confirm('Bạn chắc chắn muốn xóa công thức này?')) return;

	// Lưu danh sách ảnh trước khi xóa khỏi appData
	const recipe = appData.recipes.find((r) => r.id === id);
	const imagesToDelete = recipe ? [...(recipe.images || [])] : [];

	showLoading('Đang xóa công thức...');
	try {
		appData.recipes = appData.recipes.filter((r) => r.id !== id);
		await GitHubService.saveData(appData, `Delete recipe ${id}`);
		closeModal('detailModal');
		renderRecipes();

		// Xóa toàn bộ ảnh của công thức khỏi GitHub
		if (imagesToDelete.length > 0) {
			showLoading(`Đang xóa ${imagesToDelete.length} hình ảnh...`);
			for (const url of imagesToDelete) {
				await GitHubService.deleteImage(url).catch(() => {});
			}
		}
	} catch (err) {
		alert(err.message);
	} finally {
		hideLoading();
	}
}

// --- QUẢN LÝ KHO NGUYÊN LIỆU ---
function getExpiryStatus(expiryDate) {
	if (!expiryDate) return null;
	const parts = expiryDate.split('-').map(Number);
	if (parts.length !== 3) return null;
	const exp = new Date(parts[0], parts[1] - 1, parts[2]);
	const now = new Date();
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	const diffDays = Math.round((exp - today) / 86400000);
	const formatted = `${String(parts[2]).padStart(2, '0')}/${String(parts[1]).padStart(2, '0')}/${parts[0]}`;

	if (diffDays < 0) {
		return {
			expired: true,
			soon: false,
			formatted,
			badge: 'Đã hết hạn',
			badgeClass: 'bg-red-100 text-red-700',
			textClass: 'text-red-600 font-semibold',
		};
	}
	if (diffDays === 0) {
		return {
			expired: true,
			soon: false,
			formatted,
			badge: 'Hết hạn hôm nay',
			badgeClass: 'bg-red-100 text-red-700',
			textClass: 'text-red-600 font-semibold',
		};
	}
	if (diffDays <= 7) {
		return {
			expired: false,
			soon: true,
			formatted,
			badge: `Còn ${diffDays} ngày`,
			badgeClass: 'bg-amber-100 text-amber-800',
			textClass: 'text-amber-700 font-medium',
		};
	}
	return { expired: false, soon: false, formatted, badge: null, badgeClass: '', textClass: 'text-stone-500' };
}

function renderInventory() {
	const list = document.getElementById('inventoryList');
	const isAdmin = GitHubService.isAdmin();
	let lowStockCount = 0;

	if (appData.ingredients.length === 0) {
		list.innerHTML = `<p class="text-center py-8 text-stone-400 text-sm">Kho đang trống. Hãy thêm nguyên liệu!</p>`;
		return;
	}

	list.innerHTML = appData.ingredients
		.map((ing) => {
			const isLow = Number(ing.amount) <= Number(ing.min || 0);
			const exp = getExpiryStatus(ing.expiryDate);
			const isAlert = isLow || (exp && exp.expired);
			if (isAlert) lowStockCount++;

			return `
        <div class="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${isAlert ? 'bg-red-50/60 -mx-4 px-4 rounded-lg' : ''}">
            <div>
                <div class="flex flex-wrap items-center gap-2">
                    <span class="font-semibold text-stone-800">${ing.name}</span>
                    ${isLow ? '<span class="text-[11px] bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-medium">Sắp hết</span>' : ''}
                    ${exp && exp.badge ? `<span class="text-[11px] ${exp.badgeClass} px-2 py-0.5 rounded-full font-medium">${exp.badge}</span>` : ''}
                </div>
                <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
                    <p class="${isLow ? 'text-red-600 font-bold' : 'text-stone-600'}">
                        Còn lại: ${ing.amount} ${ing.unit}
                    </p>
                    ${exp ? `<p class="text-xs ${exp.textClass}"><i class="fa-regular fa-calendar mr-1"></i>HSD: ${exp.formatted}</p>` : ''}
                </div>
            </div>

            ${
							isAdmin
								? `
            <div class="flex items-center gap-1.5">
                <button onclick="quickAdjustStock('${ing.id}', -10)" class="px-2.5 py-1 bg-stone-100 hover:bg-stone-200 rounded text-xs font-bold">-10</button>
                <button onclick="quickAdjustStock('${ing.id}', 50)" class="px-2.5 py-1 bg-stone-100 hover:bg-stone-200 rounded text-xs font-bold">+50</button>
                <button onclick="openIngredientModal('${ing.id}')" class="p-1.5 text-blue-600 hover:bg-blue-50 rounded"><i class="fa-solid fa-pen text-xs"></i></button>
                <button onclick="deleteIngredient('${ing.id}')" class="p-1.5 text-red-600 hover:bg-red-50 rounded"><i class="fa-solid fa-trash text-xs"></i></button>
            </div>`
								: ''
						}
        </div>`;
		})
		.join('');

	const badge = document.getElementById('lowStockBadge');
	badge.innerText = lowStockCount;
	badge.classList.toggle('hidden', lowStockCount === 0);
}

async function quickAdjustStock(id, delta) {
	const ing = appData.ingredients.find((i) => i.id === id);
	if (!ing) return;
	ing.amount = Math.max(0, Number(ing.amount) + delta);
	renderInventory(); // Cập nhật UI ngay cho mượt

	try {
		await GitHubService.saveData(appData, `Quick adjust ${ing.name}`);
		renderRecipes();
	} catch (err) {
		alert('Lỗi đồng bộ kho: ' + err.message);
	}
}

function openIngredientModal(id = null) {
	if (id) {
		const ing = appData.ingredients.find((i) => i.id === id);
		document.getElementById('ingModalTitle').innerText = 'Cập nhật nguyên liệu';
		document.getElementById('ingId').value = ing.id;
		document.getElementById('ingName').value = ing.name;
		document.getElementById('ingAmount').value = ing.amount;
		document.getElementById('ingUnit').value = ing.unit;
		document.getElementById('ingMin').value = ing.min || 0;
		document.getElementById('ingExpiry').value = ing.expiryDate || '';
	} else {
		document.getElementById('ingModalTitle').innerText = 'Thêm nguyên liệu mới';
		document.getElementById('ingId').value = '';
		document.getElementById('ingName').value = '';
		document.getElementById('ingAmount').value = '';
		document.getElementById('ingUnit').value = 'gram';
		document.getElementById('ingMin').value = '50';
		document.getElementById('ingExpiry').value = '';
	}
	document.getElementById('ingredientModal').classList.remove('hidden');
}

async function handleSaveIngredient(e) {
	e.preventDefault();
	const id = document.getElementById('ingId').value;
	const expiryDate = document.getElementById('ingExpiry').value;
	const obj = {
		id: id || 'ing_' + Date.now(),
		name: document.getElementById('ingName').value.trim(),
		amount: Number(document.getElementById('ingAmount').value),
		unit: document.getElementById('ingUnit').value.trim(),
		min: Number(document.getElementById('ingMin').value),
		expiryDate: expiryDate || null,
	};

	if (id) {
		const idx = appData.ingredients.findIndex((i) => i.id === id);
		appData.ingredients[idx] = obj;
	} else {
		appData.ingredients.push(obj);
	}

	showLoading('Đang lưu kho nguyên liệu...');
	try {
		await GitHubService.saveData(appData, `Save ingredient: ${obj.name}`);
		closeModal('ingredientModal');
		renderInventory();
		renderRecipes();
	} catch (err) {
		alert(err.message);
	} finally {
		hideLoading();
	}
}

async function deleteIngredient(id) {
	if (!confirm('Xóa nguyên liệu này khỏi kho?')) return;
	showLoading('Đang xóa...');
	try {
		appData.ingredients = appData.ingredients.filter((i) => i.id !== id);
		await GitHubService.saveData(appData, `Delete ingredient ${id}`);
		renderInventory();
		renderRecipes();
	} catch (err) {
		alert(err.message);
	} finally {
		hideLoading();
	}
}

// --- CÀI ĐẶT GITHUB & TIỆN ÍCH ---
function openSettingsModal() {
	const cfg = GitHubService.getConfig();
	document.getElementById('cfgOwner').value = cfg.owner;
	document.getElementById('cfgRepo').value = cfg.repo;
	document.getElementById('cfgBranch').value = cfg.branch;
	document.getElementById('cfgToken').value = cfg.token;
	document.getElementById('settingsModal').classList.remove('hidden');
}

async function saveSettings() {
	localStorage.setItem('gh_owner', document.getElementById('cfgOwner').value.trim());
	localStorage.setItem('gh_repo', document.getElementById('cfgRepo').value.trim());
	localStorage.setItem('gh_branch', document.getElementById('cfgBranch').value.trim() || 'main');
	localStorage.setItem('gh_token', document.getElementById('cfgToken').value.trim());

	closeModal('settingsModal');
	updateAdminUI();
	await loadAllData();
}

function clearSettings() {
	localStorage.removeItem('gh_owner');
	localStorage.removeItem('gh_repo');
	localStorage.removeItem('gh_branch');
	localStorage.removeItem('gh_token');
	closeModal('settingsModal');
	updateAdminUI();
	loadAllData();
}

function openImageLightbox(index) {
	if (!lightboxImages.length) return;
	lightboxIndex = index;
	renderLightboxImage();
	document.getElementById('imageLightboxModal').classList.remove('hidden');
}

function renderLightboxImage() {
	document.getElementById('lightboxImg').src = lightboxImages[lightboxIndex];
	const hasMany = lightboxImages.length > 1;
	document.getElementById('lightboxPrev').classList.toggle('hidden', !hasMany);
	document.getElementById('lightboxNext').classList.toggle('hidden', !hasMany);
	document.getElementById('lightboxCounter').innerText = hasMany
		? `${lightboxIndex + 1} / ${lightboxImages.length}`
		: '';
}

function changeLightboxImage(delta) {
	if (lightboxImages.length <= 1) return;
	lightboxIndex = (lightboxIndex + delta + lightboxImages.length) % lightboxImages.length;
	renderLightboxImage();
}

function closeModal(id) {
	document.getElementById(id).classList.add('hidden');
}
