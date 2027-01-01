class NexusPanel extends HTMLElement {
    set hass(hass) {
        this._hass = hass
    }
    connectedCallback() {
        this.style.cssText = 'display:block;height:100%;min-height:90dvh'
        const frame = document.createElement('iframe')
        frame.title = 'Nexus Flow'
        frame.style.cssText = 'width:100%;height:100%;min-height:90dvh;display:block;border:0'
        frame.onload = () => {
            const w = frame.contentWindow
            if (w.location.pathname != '/nexus_flow_static/index.html') return
            w.startNexus(msg => this._hass.callWS(msg), () => this.dispatchEvent(new CustomEvent('hass-toggle-menu', {
                bubbles: true,
                composed: true
            })))
        }
        frame.src = '/nexus_flow_static/index.html?v=161'
        this.replaceChildren(frame)
        this._frame=frame
        this._visibility=new IntersectionObserver(([entry])=>{
            if(frame===this._frame)frame.contentWindow?.nexusVisibility?.(entry.isIntersecting)
        })
        this._visibility.observe(frame)
    }
    disconnectedCallback() {
        this._visibility?.disconnect()
        this._frame?.contentWindow?.nexusVisibility?.(false)
        this._frame=null
        this.replaceChildren()
    }
}
if (!customElements.get('nexus-flow-panel')) customElements.define('nexus-flow-panel', NexusPanel)