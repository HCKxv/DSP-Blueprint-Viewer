import * as THREE from 'three'

/** 银河系相机：左键平移、中键旋转、滚轮缩放、WASD 平移。*/
export class GalaxyCameraRig {
  constructor(camera, canvas, options = {}) {
    this.camera = camera
    this.canvas = canvas
    this.focus = (options.focus ?? new THREE.Vector3()).clone()
    this.focusWanted = this.focus.clone()
    this.distance = options.distance ?? 100
    this.distanceWanted = this.distance
    this.distanceMin = options.distanceMin ?? 0.5
    this.distanceMax = options.distanceMax ?? 12000
    this.pitch = options.pitch ?? -0.6
    this.pitchWanted = this.pitch
    this.yaw = options.yaw ?? 0
    this.yawWanted = this.yaw
    this.pitchMin = (-85 * Math.PI) / 180
    this.pitchMax = (85 * Math.PI) / 180
    this.pitchSensitivity = 2
    this.yawSensitivity = 3
    this.rotateSpeed = 0.55
    this.panSpeed = 1
    this.damping = 16
    this.rotateButton = 1
    this.panButton = 0
    this.pressed = null
    this.last = { x: 0, y: 0 }
    this.keys = new Set()
    this.onRender = () => {}
    this.lastInteraction = 0
    this.pump = 0
    this.bind()
    this.apply()
    this.startPump()
  }

  bind() {
    this.handleDown = (event) => {
      if (event.button !== this.rotateButton && event.button !== this.panButton) return
      this.pressed = event.button
      this.last.x = event.clientX
      this.last.y = event.clientY
      this.lastInteraction = performance.now()
      try {
        this.canvas.setPointerCapture(event.pointerId)
      } catch {
        /* 合成事件没有真实 pointerId */
      }
    }
    this.handleMove = (event) => {
      if (this.pressed === null) return
      const height = Math.max(this.canvas.clientHeight, 1)
      const dx = (event.clientX - this.last.x) / height
      const dy = (event.clientY - this.last.y) / height
      this.last.x = event.clientX
      this.last.y = event.clientY
      this.lastInteraction = performance.now()
      if (this.pressed === this.rotateButton) {
        this.yawWanted -= dx * this.rotateSpeed * this.yawSensitivity * 4
        this.pitchWanted -= dy * this.rotateSpeed * this.pitchSensitivity * 4
        this.pitchWanted = Math.min(this.pitchMax, Math.max(this.pitchMin, this.pitchWanted))
      } else {
        const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
        const side = new THREE.Vector3(forward.z, 0, -forward.x)
        this.focusWanted.addScaledVector(side, dx * this.distance * 1.2)
        this.focusWanted.addScaledVector(forward, dy * this.distance * 1.2)
      }
    }
    this.handleUp = (event) => {
      if (this.pressed === null) return
      this.pressed = null
      try {
        this.canvas.releasePointerCapture(event.pointerId)
      } catch {
        /* 合成事件没有真实 pointerId */
      }
    }
    this.handleWheel = (event) => {
      event.preventDefault()
      const step = Math.sign(event.deltaY)
      this.distanceWanted *= Math.pow(12, step * 0.12)
      this.distanceWanted = Math.min(this.distanceMax, Math.max(this.distanceMin, this.distanceWanted))
      this.lastInteraction = performance.now()
    }
    this.handleKeyDown = (event) => {
      const key = event.key.toLowerCase()
      if (key === 'w' || key === 'a' || key === 's' || key === 'd') {
        this.keys.add(key)
        this.lastInteraction = performance.now()
      }
    }
    this.handleKeyUp = (event) => this.keys.delete(event.key.toLowerCase())
    this.handleContext = (event) => event.preventDefault()

    this.canvas.addEventListener('pointerdown', this.handleDown)
    this.canvas.addEventListener('pointermove', this.handleMove)
    this.canvas.addEventListener('pointerup', this.handleUp)
    this.canvas.addEventListener('pointercancel', this.handleUp)
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false })
    this.canvas.addEventListener('contextmenu', this.handleContext)
    window.addEventListener('keydown', this.handleKeyDown)
    window.addEventListener('keyup', this.handleKeyUp)
  }

  setFocus(target) {
    this.focus.copy(target)
    this.focusWanted.copy(target)
    this.apply()
  }

  setDistance(distance) {
    this.distance = distance
    this.distanceWanted = Math.min(this.distanceMax, Math.max(this.distanceMin, distance))
    this.apply()
  }

  apply() {
    // Three.js 相机朝 -Z 看，所以相机放在焦点的 +Z 方向（Unity 相机朝 +Z，用的是 -Z）。
    const offset = new THREE.Vector3(0, 0, this.distance)
    offset.applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'))
    this.camera.position.copy(this.focus).add(offset)
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ')
  }

  update(dt) {
    if (this.keys.size) {
      const step = dt * this.distance * 0.9
      const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
      const side = new THREE.Vector3(forward.z, 0, -forward.x)
      if (this.keys.has('w')) this.focusWanted.addScaledVector(forward, step)
      if (this.keys.has('s')) this.focusWanted.addScaledVector(forward, -step)
      if (this.keys.has('a')) this.focusWanted.addScaledVector(side, -step)
      if (this.keys.has('d')) this.focusWanted.addScaledVector(side, step)
    }
    const t = 1 - Math.exp(-this.damping * dt)
    this.pitch += (this.pitchWanted - this.pitch) * t
    this.yaw += (this.yawWanted - this.yaw) * t
    this.distance += (this.distanceWanted - this.distance) * t
    this.focus.lerp(this.focusWanted, t)
    this.apply()
  }

  startPump() {
    let last = performance.now()
    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      const active = this.pressed !== null || this.keys.size > 0 || now - this.lastInteraction < 400
      if (active) {
        this.update(dt)
        this.onRender()
      }
      this.pump = requestAnimationFrame(tick)
    }
    this.pump = requestAnimationFrame(tick)
  }

  dispose() {
    cancelAnimationFrame(this.pump)
    this.canvas.removeEventListener('pointerdown', this.handleDown)
    this.canvas.removeEventListener('pointermove', this.handleMove)
    this.canvas.removeEventListener('pointerup', this.handleUp)
    this.canvas.removeEventListener('pointercancel', this.handleUp)
    this.canvas.removeEventListener('wheel', this.handleWheel)
    this.canvas.removeEventListener('contextmenu', this.handleContext)
    window.removeEventListener('keydown', this.handleKeyDown)
    window.removeEventListener('keyup', this.handleKeyUp)
  }
}
