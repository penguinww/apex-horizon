import type { EventBus, PaintFinish } from '../core/EventBus';
import {
  CAR_CATALOG,
  PAINT_SWATCHES,
  RIM_SWATCHES,
  type CarCategory,
  type CarSpec
} from '../vehicles/CarCatalog';

export class GarageUI {
  private readonly root = document.getElementById('garage-ui')!;
  private readonly listEl = document.getElementById('garage-car-list')!;
  private readonly countEl = document.getElementById('garage-count')!;
  private readonly classEl = document.getElementById('garage-car-class')!;
  private readonly nameEl = document.getElementById('garage-car-name')!;
  private readonly speedBar = document.getElementById('stat-speed')!;
  private readonly speedVal = document.getElementById('stat-speed-val')!;
  private readonly accelBar = document.getElementById('stat-accel')!;
  private readonly accelVal = document.getElementById('stat-accel-val')!;
  private readonly handlingBar = document.getElementById('stat-handling')!;
  private readonly handlingVal = document.getElementById('stat-handling-val')!;
  private readonly brakingBar = document.getElementById('stat-braking')!;
  private readonly brakingVal = document.getElementById('stat-braking-val')!;

  private readonly paintSwatchesEl = document.getElementById('paint-swatches')!;
  private readonly rimSwatchesEl = document.getElementById('rim-swatches')!;
  private readonly finishBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#finish-buttons .finish-btn')
  );
  private readonly tabBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#garage-category-tabs .garage-tab')
  );
  private readonly btnDrive = document.getElementById('btn-drive')!;

  private activeCategory: 'all' | CarCategory = 'all';
  private selectedCarId = CAR_CATALOG[0].id;
  private selectedPaint = CAR_CATALOG[0].defaultColor;
  private selectedFinish: PaintFinish = 'metallic';
  private selectedRim = CAR_CATALOG[0].defaultRimColor;

  constructor(private readonly bus: EventBus) {
    this.countEl.textContent = `${CAR_CATALOG.length} CARS`;
    this.buildSwatches();
    this.bindControls();
    this.renderCarList();
    this.syncCarDetails(CAR_CATALOG[0]);
  }

  private bindControls(): void {
    this.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeCategory = (btn.dataset.cat as 'all' | CarCategory) || 'all';
        this.tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
        this.renderCarList();
      });
    });

    this.finishBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedFinish = (btn.dataset.finish as PaintFinish) || 'metallic';
        this.finishBtns.forEach((b) => b.classList.toggle('active', b === btn));
        this.bus.emit('car:paint', { color: this.selectedPaint, finish: this.selectedFinish });
      });
    });

    this.btnDrive.addEventListener('click', () => {
      this.bus.emit('mode:change', { mode: 'driving' });
    });
  }

  private buildSwatches(): void {
    this.paintSwatchesEl.innerHTML = '';
    for (const s of PAINT_SWATCHES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-dot';
      btn.style.backgroundColor = s.hex;
      btn.title = s.name;
      btn.dataset.hex = s.hex;
      btn.addEventListener('click', () => {
        this.selectedPaint = s.hex;
        this.highlightActiveSwatches();
        this.bus.emit('car:paint', { color: this.selectedPaint, finish: this.selectedFinish });
      });
      this.paintSwatchesEl.appendChild(btn);
    }

    this.rimSwatchesEl.innerHTML = '';
    for (const r of RIM_SWATCHES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-dot';
      btn.style.backgroundColor = r.hex;
      btn.title = r.name;
      btn.dataset.hex = r.hex;
      btn.addEventListener('click', () => {
        this.selectedRim = r.hex;
        this.highlightActiveSwatches();
        this.bus.emit('car:rims', { color: this.selectedRim });
      });
      this.rimSwatchesEl.appendChild(btn);
    }
  }

  private highlightActiveSwatches(): void {
    this.paintSwatchesEl.querySelectorAll<HTMLButtonElement>('.swatch-dot').forEach((b) => {
      b.classList.toggle('active', b.dataset.hex === this.selectedPaint);
    });
    this.rimSwatchesEl.querySelectorAll<HTMLButtonElement>('.swatch-dot').forEach((b) => {
      b.classList.toggle('active', b.dataset.hex === this.selectedRim);
    });
  }

  private renderCarList(): void {
    this.listEl.innerHTML = '';
    const filtered =
      this.activeCategory === 'all'
        ? CAR_CATALOG
        : CAR_CATALOG.filter((c) => c.category === this.activeCategory);

    for (const car of filtered) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `garage-car-item${car.id === this.selectedCarId ? ' active' : ''}`;
      item.dataset.carId = car.id;
      item.innerHTML = `
        <span class="car-item-dot" style="background:${car.defaultColor}"></span>
        <span class="car-item-meta">
          <strong>${car.shortName}</strong>
          <small>${car.topSpeedKmh} KM/H · ${car.powertrain}</small>
        </span>
      `;
      item.addEventListener('click', () => {
        this.selectCar(car);
      });
      this.listEl.appendChild(item);
    }
  }

  public selectCar(car: CarSpec): void {
    this.selectedCarId = car.id;
    this.selectedPaint = car.defaultColor;
    this.selectedRim = car.defaultRimColor;
    this.syncCarDetails(car);
    this.listEl.querySelectorAll<HTMLButtonElement>('.garage-car-item').forEach((el) => {
      el.classList.toggle('active', el.dataset.carId === car.id);
    });
    this.bus.emit('car:select', { carId: car.id });
  }

  public syncCarDetails(car: CarSpec): void {
    this.classEl.textContent = car.engineLabel;
    this.nameEl.textContent = car.name;

    const speedPct = Math.min(100, Math.round((car.topSpeedKmh / 430) * 100));
    this.speedBar.style.width = `${speedPct}%`;
    this.speedVal.textContent = `${car.topSpeedKmh}`;

    this.accelBar.style.width = `${car.accelScore}%`;
    this.accelVal.textContent = `${car.accelScore}`;

    this.handlingBar.style.width = `${car.handlingScore}%`;
    this.handlingVal.textContent = `${car.handlingScore}`;

    this.brakingBar.style.width = `${car.brakingScore}%`;
    this.brakingVal.textContent = `${car.brakingScore}`;

    this.highlightActiveSwatches();
  }

  public setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }
}
