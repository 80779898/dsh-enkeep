/**
 * dsh-enkeep — Client half of the bundle.
 *
 * Capabilities, no dependencies on other plugins:
 *   1) Chat column width: narrow (native) / wide (no 920px cap) via a
 *      <style> tag (inserted into document.head, cleaned up on unload) that
 *      overrides --dsh-chat-content-width directly on [data-conversation-content]
 *      (body-level overrides fail: the conversation DIV defines that variable
 *      itself, and 100% resolves in differing containing blocks).
 *   2) Activity left column: we shadow the official sidebar's child seats
 *      (brand mark, brand name, browsing area) so the whole column is ours: our
 *      logo, our title, our two new-session buttons in place of the official
 *      new-session row, a stacked conversation/workspace list, and one footer
 *      action that switches back to the official sidebar. The official shell
 *      keeps drawing the frame, which is what keeps the native collapse/widen
 *      control and the native settings button alive. `sidebarMode` switches
 *      between our column and the official sidebar.
 *
 * State is the Host plugin's volatile Config, read/written through
 * ctx.configForms.get('enkeep') — no custom RPC, no state file.
 */

window.__ModuleLoader__.load({
  id: 'dsh-enkeep',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    // react-dom is a platform seed word in the web frontend; createPortal is the
    // official DSH dialog pattern. Guarded so non-DOM contexts still render.
    let ReactDOM = null
    try { ReactDOM = require('react-dom') } catch (e) { ReactDOM = null }
    const portalToBody = (node) => (node && ReactDOM && typeof document !== 'undefined' && document.body)
      ? ReactDOM.createPortal(node, document.body)
      : node

    // Official primitives are a platform static module (react / primitives are
    // injected by the loader). Reusing the app's own markdown renderer and icon
    // set keeps the skill viewer visually identical to the rest of DSH and
    // avoids bundling a second markdown implementation.
    let primitives = null
    try { primitives = require('@deepseek-ai/dsh-client-ui-primitives') } catch (error) {
      console.warn('[enkeep] ui primitives unavailable:', error)
    }
    // `MarkdownText` is memo/forwardRef-wrapped, so it is an object, not a
    // plain function — accept both shapes when probing the export.
    const isComponent = (value) => typeof value === 'function' ||
      (value !== null && typeof value === 'object' && value.$$typeof !== undefined)
    const MarkdownText = primitives && isComponent(primitives.MarkdownText) ? primitives.MarkdownText : null
    const IconCopyPath = primitives && primitives.IconCopyOutlineRegular ? primitives.IconCopyOutlineRegular : null
    const IconInspectPath = primitives && primitives.IconInspectOutlineRegular ? primitives.IconInspectOutlineRegular : null
    const IconTrashPath = primitives && primitives.IconTrashOutlineRegular ? primitives.IconTrashOutlineRegular : null

    // The app's markdown renderer reads per-block labels (`labels.code.*` for the
    // code-block toolbar, `labels.footnotes.*`), so a bare `text` prop throws as
    // soon as the body contains a fenced block. Supply the strings ourselves —
    // the surrounding look comes from the official markdown design tokens.
    const MARKDOWN_LABELS = {
      code: {
        copyLabel: '复制代码',
        copiedLabel: '已复制',
        toolbarLabels: { copy: '复制代码', copied: '已复制', wrap: '自动换行', unwrap: '取消自动换行' },
      },
      footnotes: { title: '脚注', backLabel: '返回正文' },
    }

    // Skill body / delete routes live next to the legacy list route on the Host.
    const SKILLS_BODY_URL = '/dsh-enkeep-skills/body'
    const SKILLS_DELETE_URL = '/dsh-enkeep-skills/delete'
    const SKILLS_HEADERS = { 'x-dsh-enkeep-skills': '1' }

    /** Copy text to the clipboard; falls back to execCommand when the async API is denied. */
    async function copyTextToClipboard(text) {
      if (typeof text !== 'string' || text === '') return false
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard
          && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch (error) { /* permission denied → legacy path */ }
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', 'readonly')
        area.style.position = 'fixed'
        area.style.top = '-1000px'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(area)
        return ok === true
      } catch (error) {
        console.warn('[enkeep] clipboard copy failed:', error)
        return false
      }
    }

    /** A markdown renderer failure must degrade to <pre>, never blank the dialog. */
    class MarkdownBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { failed: false }
      }

      static getDerivedStateFromError() { return { failed: true } }

      componentDidCatch(error) { console.warn('[enkeep] markdown render failed:', error) }

      render() {
        if (this.state.failed || this.props.component === null) return this.props.fallback
        return this.props.children
      }
    }

    /** Markdown body of one skill; throws with a readable message on failure. */
    async function fetchSkillBody(cwd, skillPath, signal) {
      const query = new URLSearchParams()
      if (typeof cwd === 'string' && cwd !== '') query.set('cwd', cwd)
      query.set('path', skillPath)
      const response = await fetch(SKILLS_BODY_URL + '?' + query.toString(), {
        headers: SKILLS_HEADERS,
        signal,
      })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data || data.ok !== true) {
        const message = data && typeof data.error === 'string' ? data.error : 'HTTP ' + response.status
        throw new Error(message)
      }
      return { body: typeof data.body === 'string' ? data.body : '', truncated: data.truncated === true }
    }

    /** Remove one skill from disk through the Host route. */
    async function deleteSkillFile(cwd, skillPath) {
      const response = await fetch(SKILLS_DELETE_URL, {
        method: 'POST',
        headers: Object.assign({ 'content-type': 'application/json' }, SKILLS_HEADERS),
        body: JSON.stringify({ cwd, path: skillPath }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data || data.ok !== true) {
        const message = data && typeof data.error === 'string' ? data.error : 'HTTP ' + response.status
        throw new Error(message)
      }
      return data
    }

    const NAMESPACE = 'enkeep'
    const PANEL_ID = 'enkeep'

    // Wide-mode CSS — injected as a <style> element in document.head (the
    // pattern dsh-im uses for normal bundle plugins; the `styles` closure
    // parameter is only available to dynamic packages, so it is NOT used here).
    //
    // WHY NOT theme.overrideTokens on <body>: the conversation bundle defines
    // `--dsh-chat-content-width` on its own body DIV (with a 920px cap), and an
    // element's own custom property shadows one inherited from <body>. Two
    // attempted body overrides both failed in real-browser (Edge) tests:
    //   - `var(--dsh-conversation-column-width)` resolves in BODY context,
    //     where that JS-written variable is absent -> fell back to 100vw
    //     (ignored the sidebar, chat/input wider than the real column).
    //   - `100%` resolves in each USE site's containing block; the text column
    //     and the composer stack have DIFFERENT containing blocks, so the same
    //     expression produced different widths (text shrank inside input).
    //
    // The correct fix mirrors the original wb-01 patch: override
    // `--dsh-chat-content-width` DIRECTLY on the conversation body DIV, using
    // a stable semantic selector `[data-conversation-content]` (no CSS-module
    // hash). There, `var(--dsh-conversation-column-width)` resolves in the
    // DIV's context and picks up the real JS-written column width. The composer
    // card is natively `calc(content-width + 32px)`, so input and text stay
    // Native composer is calc(content-width + 32px), i.e. input 32px wider than
    // the chat text by design. User wants them equal, so also pin the composer
    // to the same width (Edge test: text 1136, input 1136, diff 0px).
    const WIDE_CSS = [
      '[data-conversation-content]{',
      '--dsh-chat-content-width:clamp(640px,calc(var(--dsh-conversation-column-width,100%) - 64px),100%)!important;',
      '--dsh-composer-card-max-width:var(--dsh-chat-content-width)!important;',
      '}',
    ].join('\n')
    const WIDE_STYLE_ID = 'enkeep-wide'

    // Insert our own <style> tag, idempotent by data attribute, with a disposer.
    // This is the dsh-im pattern for normal bundle plugins (no `styles` facade).
    function installWideStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${WIDE_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = WIDE_STYLE_ID
      style.textContent = WIDE_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // --- Mermaid fit CSS (图表宽度铺满聊天栏、高度按比例自适应) --------------
    // 只命中 dsh-mermaid 渲染出的 .dsh-mmd* 元素；未安装该插件时是死规则，
    // 对 dsh-enkeep 自身零影响。不改第三方文件，避免其升级覆盖。
    // html body 前缀把 specificity 提到 (0,1,3)，高于 dsh-mermaid card.css
    // 的 (0,1,1)，因此即便其 <link> 后加载，同为 !important 时我方仍胜出。
    const MERMAID_FIT_STYLE_ID = 'enkeep-mermaid-fit'
    const MERMAID_FIT_CSS = [
      'html body .dsh-mmd-pane:has(>svg){',
      'height:auto!important;overflow:visible!important;display:block!important;',
      '}',
      'html body .dsh-mmd-pane>svg{',
      // max-width:none 与对方同值，属防御性冗余：对方升级若改此值仍能铺满
      'width:100%!important;max-width:none!important;height:auto!important;margin:0!important;',
      '}',
    ].join('\n')

    function installMermaidFitStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${MERMAID_FIT_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = MERMAID_FIT_STYLE_ID
      style.textContent = MERMAID_FIT_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // --- Left column CSS (scoped to our own sidebar root) -------------------
    // 所有选择器都挂在 [data-enkeep-sidebar] 下；样式常驻，模式切换只挂/撤组件。
    const ACTIVITY_STYLE_ID = 'enkeep-activity'
    const ACTIVITY_CSS = [
      // 横向留白交给内部各段（section）自己承担，根节点不设左右 padding：
      // 官方 regionArea 的右边界就是侧栏分割线，只有让滚动容器铺满到分割线，
      // 纵向滚动条才会像官方那样紧贴那条竖线。
      '[data-enkeep-sidebar]{',
      'box-sizing:border-box;height:100%;display:flex;flex-direction:column;gap:4px;',
      'padding:0 0 6px;font-size:13px;color:inherit;}',
      // 底部模式切换键：常驻官方 footer 动作列表（两种模式都在），但收成
      // 32×32 图标键。官方 footer 只有「更多」一行，而动作区是排在它上面的
      // 一整行——留在文档流里就白占 32px。做法是把动作区整体移出文档流，
      // 再把图标键钉在「更多」行的右端：视觉上等于「更多」行右侧多了一个图
      // 标键，不新增行。文字提示降级给 title / aria-label（无可见文字）。
      '[data-enkeep-switch]{border:0;background:transparent;color:inherit;cursor:pointer;',
      'width:32px;height:32px;padding:0;border-radius:8px;',
      'display:inline-flex;align-items:center;justify-content:center;flex:none;}',
      '[data-enkeep-switch]:hover{background:var(--dsw-alias-interactive-bg-hover);}',
      '[data-enkeep-switch-mark]{display:inline-flex;flex:none;}',
      // `data-enkeep-switch-seat` 只在该座位注册成功时挂着（见 createSidebarSurface），
      // 座位注册失败就整段不生效，官方 footer 保持原样。
      // `:has(> :only-child)` 是共存护栏：动作区里只要多出第二个条目（ds-bot 的
      // `BotReturn` 是 button，它的 `FooterAccount` 是 span），条目的包装就不再是
      // 唯一子项，规则整体失效、退回普通文档流——多个条目各占一行，而不是被一起
      // 塞进 32×32 的角落互相叠住。注意 CSS 禁止 :has() 嵌套，所以这里用两个
      // 平级的 :has()，而不是 `:not(:has(> :not(...)))` 那种写法（会被整条丢弃）。
      // 右侧 -2px：官方「更多」行自己用 `margin:4px -2px` 出血，图标键对齐它
      // 的右端才是同一条视觉基线；bottom:4px 让 32px 键与 32px 行同高。
      'html[data-enkeep-switch-seat] [class*="_footArea"]{position:relative;}',
      'html[data-enkeep-switch-seat] [class*="_footerActions"]:has([data-enkeep-switch]):has(> :only-child){',
      'position:absolute;right:-2px;bottom:4px;height:32px;width:auto;z-index:2;',
      'display:flex;align-items:center;justify-content:flex-end;}',
      // 收窄成 56px rail 时恢复原状：栏内放不下并排两个 32px 图标，让切换键
      // 单独占「更多」图标上方一行（官方 rail 本来就把两个区域上下居中排）。
      'html[data-enkeep-switch-seat] [class*="_collapsed"] [class*="_footerActions"]:has([data-enkeep-switch]):has(> :only-child){',
      'position:static;right:auto;bottom:auto;height:auto;z-index:auto;}',
      // 深色主题只压「白」这一项：DSH 深色正文接近纯白（#f9fafb），大面积压在
      // #151517 上比同屏 VS Code 刺眼。三档由 darkTextTone 决定（Host 把
      // --enkeep-fg 写到 :root；default 档移除变量，落回字面量 #f9fafb）。
      // 规则全部写在我们自己的样式表里，回落值用字面量而不是 DSH 令牌，这样
      // DSH 升级改令牌名也不会把我们的界面拖回近白。
      // 覆盖范围：
      //   1) 自有根：侧栏 / 查看器 / 弹窗 / 复制提示 / 上次提问条；
      //   2) 落在官方座位里、不在任何自有根下的两块：品牌名、底部切换键；
      //   3) 查看器里自带文字色的代码块容器（`md-code-block` 及其横幅/正文）；
      //   4) 官方 markdown 容器——它自己声明了 color，优先级高于外层容器，
      //      只能按稳定的 CSS 模块前缀 `_markdown_` 命中，否则聊天正文仍是近白。
      'body[data-ds-dark-theme] [data-enkeep-sidebar],',
      'body[data-ds-dark-theme] [data-enkeep-viewer],',
      'body[data-ds-dark-theme] [data-enkeep-modal],',
      'body[data-ds-dark-theme] [data-enkeep-copy-hint],',
      'body[data-ds-dark-theme] [data-enkeep-lastprompt],',
      'body[data-ds-dark-theme] [data-enkeep-brand],',
      'body[data-ds-dark-theme] [data-enkeep-switch]{color:var(--enkeep-fg, #f9fafb);}',
      'body[data-ds-dark-theme] [data-enkeep-sidebar] [data-enkeep-new],',
      'body[data-ds-dark-theme] [data-enkeep-viewer] [class*="md-code-block"],',
      'body[data-ds-dark-theme] [data-enkeep-viewer] [class*="_bannerWrap_"],',
      'body[data-ds-dark-theme] [data-enkeep-viewer] [class*="md-code-block"] [class*="_content_"],',
      'body[data-ds-dark-theme] [data-enkeep-viewer] pre,',
      'body[data-ds-dark-theme] [data-enkeep-viewer] code,',
      'body[data-ds-dark-theme] [data-enkeep-modal] strong,',
      'body[data-ds-dark-theme] [data-enkeep-modal] p,',
      'body[data-ds-dark-theme] [data-enkeep-modal] code{color:var(--enkeep-fg, #f9fafb);}',
      'body[data-ds-dark-theme] [class*="_markdown_"]{color:var(--enkeep-fg, #f9fafb);}',
      // Shiki code blocks carry an inline `color:var(--shiki-foreground)`; when
      // that variable is undefined the declaration is invalid and the block
      // falls back to inheriting the official near-white. Defining it on our
      // viewer root makes the plain code text follow the tone too (syntax
      // tokens keep their own colours).
      'body[data-ds-dark-theme] [data-enkeep-viewer]{--shiki-foreground:var(--enkeep-fg, #f9fafb);}',
      '[data-enkeep-activity-list]{display:flex;flex-direction:column;gap:4px;',
      'flex:1 1 auto;min-height:0;}',
      // 只纵向滚动：横向一律裁掉。侧栏最窄 264px，出现横向滚动条只可能是
      // 某个子项算宽了（历史上是 width:100% + padding 的 content-box 叠加）。
      // 侧栏是两块同级区域：上「对话」、下「提示词/工作区/技能」。两块各自
      // 「固定头部 + 内部滚动体」，谁内容多谁滚，互不把对方顶走。
      // 横向内缩只能放在滚动体内部：滚动条画在滚动体的右边缘，而滚动体本身
      // 必须铺到侧栏最右（官方 regionArea 用负 margin 抵消外壳的 12px 内边距）。
      // 内缩一旦留在外层 section 上，滚动体右边缘就被推进去 12px，竖滚动条
      // 于是离分隔竖线空出一道缝——即「滚动条又离右侧竖线远了」这个回归。
      // 滚动条外观照官方继承、一个字都不写：官方 theme 已给全局 5px 宽 +
      // `--dsh-scrollbar-thumb` 令牌色，侧栏外壳再把该令牌重绑到更暗的 L2 档，
      // 并在指针离开侧栏时置 transparent（quietBars）。自己抄一份反而会和
      // 官方条纹/配色漂移，所以这里只管几何。
      '[data-enkeep-conversations-scroll],[data-enkeep-bottom-scroll]{flex:1 1 auto;',
      'min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;',
      'padding:0 var(--dsh-sidebar-inline-padding, 12px);}',
      // 顶部两个自建入口（回退 + 点击转发目标）：默认被顶栏 22×22 的 +A / +S
      // 小按钮取代（html[data-enkeep-header-new] 时本行 display:none），只有小
      // 按钮注入失败时才显示；小按钮点击转发到这里，复用 runAction / busy。
      // 样式对齐官方 `_newSession`：38px 高、radius-md(12)、1px border-l3、
      // elevated 填充、14px/500 标签、14px 图标、hover 用 floating-hover。
      '[data-enkeep-new-row]{display:grid;grid-template-columns:1fr 1fr;gap:6px;',
      'margin:0 calc(var(--dsh-sidebar-inline-padding, 12px) + 2px) 12px;}',
      '[data-enkeep-new]{box-sizing:border-box;display:inline-flex;align-items:center;',
      'justify-content:center;gap:6px;height:38px;min-width:0;padding:8px 10px;',
      'border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md, 12px);',
      'background:var(--dsw-alias-button-elevated-fill, #fff);color:var(--enkeep-fg, var(--dsw-alias-label-primary));',
      'font-size:14px;font-weight:500;line-height:22px;cursor:pointer;overflow:hidden;',
      'white-space:nowrap;}',
      '[data-enkeep-new]:hover:not(:disabled){background:var(--dsw-alias-button-floating-hover);}',
      '[data-enkeep-new]:disabled{opacity:.45;cursor:default;}',
      '[data-enkeep-new] svg{flex:0 0 auto;}',
      '[data-enkeep-new-label]{overflow:hidden;text-overflow:ellipsis;}',
      // 对话一段常驻；提示词 / 工作区 / 技能三个低频段合成一个页签区（默认提示词）。
      '[data-enkeep-section]{display:flex;flex-direction:column;gap:2px;min-width:0;',
      'padding:0;}',
      // 回退规则（旧行为）：上段吃剩余空间（内部滚动），下段按内容自适应但不超过
      // 上限；下段内容多到超过上限时，只有它自己的内容区滚动。
      '[data-enkeep-section="conversations"]{flex:1 1 auto;min-height:96px;}',
      '[data-enkeep-section="bottom"]{flex:0 0 auto;min-height:0;max-height:min(45%, 380px);}',
      // 上面两条是回退（不支持 max-content 时维持旧行为）。支持时改为内容驱动：
      // flex-basis 0 让两区先各分一半，max-content 把内容不足一半的一区冻结在
      // 内容高度，剩余空间自动重分配给另一区；两边都超一半则各一半、各自滚动。
      '@supports (max-height: max-content){',
      '[data-enkeep-section="conversations"],[data-enkeep-section="bottom"]{',
      'flex:1 1 0;min-height:0;max-height:max-content;}',
      '}',
      '[data-enkeep-section] + [data-enkeep-section]{margin-top:8px;}',
      '[data-enkeep-section-head]{display:flex;align-items:center;gap:6px;',
      'font-size:12px;opacity:1;padding:2px var(--dsh-sidebar-inline-padding, 12px);user-select:none;}',
      '[data-enkeep-section-head] > span{opacity:.6;font-size:11px;}',
      '[data-enkeep-section-head] strong{font-weight:600;}',
      '[data-enkeep-section-actions]{display:flex;align-items:center;gap:2px;margin-left:auto;opacity:.75;}',
      '[data-enkeep-bottom-tabs]{display:flex;align-items:center;gap:2px;min-width:0;}',
      '[data-enkeep-bottom-tab]{display:flex;align-items:center;gap:4px;border:0;border-radius:6px;',
      'background:transparent;color:inherit;cursor:pointer;font-size:12px;line-height:1;',
      'padding:3px 6px;opacity:.6;}',
      '[data-enkeep-bottom-tab]:hover{background:var(--dsw-alias-bg-layer-3);opacity:.9;}',
      '[data-enkeep-bottom-tab][data-enkeep-tab-active]{background:var(--dsw-alias-bg-layer-2);',
      'opacity:1;font-weight:600;}',
      '[data-enkeep-bottom-tab] > span{font-size:11px;font-weight:400;opacity:.6;}',
      // 技能段：chip 组 + 只读行。行结构与对话行/工作区行同构（背景画在行容器上），
      // 名称与描述共用一行、单行省略，避免长描述把侧栏顶出横向滚动条。
      '[data-enkeep-skill-bar]{display:flex;align-items:center;gap:4px;padding:2px 2px 4px;}',
      '[data-enkeep-skill-filter]{border:1px solid transparent;background:transparent;color:inherit;',
      'cursor:pointer;font-size:11px;line-height:1;padding:4px 8px;border-radius:999px;opacity:.65;}',
            '[data-enkeep-skill-filter]:hover{background:var(--dsw-alias-bg-layer-3);opacity:.9;}',
      '[data-enkeep-skill-filter]:disabled{opacity:.45;cursor:default;}',
      '[data-enkeep-skill-filter]:disabled:hover{background:transparent;opacity:.45;}',
      '[data-enkeep-skill-filter][aria-pressed="true"]{background:var(--dsw-alias-bg-layer-2);',
      'border-color:var(--dsw-alias-border-l3);opacity:1;font-weight:600;}',
      '[data-enkeep-skill-item]{display:flex;align-items:center;width:100%;box-sizing:border-box;border-radius:6px;}',
      '[data-enkeep-skill-item]:hover{background:var(--dsw-alias-bg-layer-3);}',
      '[data-enkeep-skill-main]{display:flex;align-items:baseline;gap:8px;flex:1 1 auto;min-width:0;',
      'border:0;border-radius:6px;padding:5px 8px;background:transparent;color:inherit;cursor:pointer;',
      'font-size:12px;text-align:left;}',
      '[data-enkeep-skill-name]{flex:0 0 auto;max-width:56%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '[data-enkeep-skill-desc]{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;',
      'white-space:nowrap;font-size:11px;opacity:.6;}',
      '[data-enkeep-skill-note]{padding:4px 8px 6px;font-size:12px;opacity:.6;}',
      '[data-enkeep-skill-retry]{border:0;background:transparent;cursor:pointer;padding:4px 8px 6px;',
      'font-size:12px;text-align:left;color:var(--dsw-alias-state-danger-primary, #d9534f);opacity:.85;}',
      '[data-enkeep-skill-retry]:hover{text-decoration:underline;}',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-skill-panel]{display:none!important;}',
      // 上区列表独立滚动；标题行与底部官方设置行固定。
      // 56px rail：活动列表整体已被 enkeep-header-new 表按 display:none 隐藏
      // （见 installHeaderNew）；下面这些细粒度隐藏规则保留作防御，列表若因故
      // 恢复显示也不会露出文字/计数/外派子树。收起时只留官方 logo 行、模式开关
      // 与官方设置/账号入口。
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-new-row],',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-section-head],',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-activity-label],',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-activity-count],',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-assistant-badge],',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-activity-row-actions],',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-workspace-label],',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-worker-list],',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-worker-empty],',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-worker-error]{display:none!important;}',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-activity-main],',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-activity-workspace]{',
      'justify-content:center;padding:5px 2px;}',
      // 官方侧栏外壳保留：收窄/显宽与底部设置按钮都是原生的，我们不重画。
      // 只隐藏全局面板行与官方「新建会话」行（后者由我们顶栏的 +A / +S 小入口
      // 取代，隐藏的大按钮行只作转发目标与回退），
      // 做法与 ds-bot 一致（`nav[class*="_panelList"]` 是官方 SidebarRoot CSS
      // Module 的面板行容器，`[class*="_newSession"]` 是它的新建会话行）。
      'html[data-enkeep-surface] nav[class*="_panelList"]{display:none!important;}',
      'html[data-enkeep-surface] [class*="_newSession"]{display:none!important;}',
      // 外派子树（挂在助手对话行下面）：层级只靠 12px 缩进 + 12px 小字 + 状态点表达，
      // 不画竖线、不用整行加粗——子行仍是普通行结构，hover 背景画在整行、文字单行省略。
      '[data-enkeep-activity-group]{display:flex;flex-direction:column;min-width:0;}',
      '[data-enkeep-worker-list]{display:flex;flex-direction:column;gap:1px;',
      'margin:1px 0 3px 12px;}',
      '[data-enkeep-worker-item]{display:flex;align-items:center;gap:6px;width:100%;',
      'box-sizing:border-box;border:0;border-radius:6px;padding:4px 6px;',
      'background:transparent;color:inherit;cursor:pointer;font-size:12px;text-align:left;}',
      '[data-enkeep-worker-item]:hover{background:var(--dsw-alias-bg-layer-3);}',
      // 当前外派：背景 + 左侧强调条，与 hover 区分；点外派只切换高亮，
      // 上区助手对话与整棵子树都保持不动（见 derived-current 校正的 worker 分支）。
      '[data-enkeep-worker-item][data-enkeep-worker-current]{',
      'background:var(--dsw-alias-bg-layer-2);',
      'box-shadow:inset 2px 0 0 var(--dsw-alias-state-success-primary, #35b37e);}',
      '[data-enkeep-worker-dot]{flex:0 0 auto;width:6px;height:6px;border-radius:50%;',
      'background:var(--dsw-alias-text-4, #8b8b8b);}',
      '[data-enkeep-worker-dot="ongoing"]{background:var(--dsw-alias-state-success-primary, #35b37e);',
      'animation:enkeep-activity-pulse 1.6s ease-in-out infinite;}',
      '[data-enkeep-worker-dot="awaiting"]{background:transparent;box-sizing:border-box;',
      'border:2px solid var(--dsw-alias-state-warn-label, #d89614);}',
      '[data-enkeep-worker-dot="unread"]{background:var(--dsw-alias-state-warn-label, #d89614);',
      'box-shadow:0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-warn-label, #d89614) 25%, transparent);}',
      '[data-enkeep-worker-dot="idle"]{background:var(--dsw-alias-text-4, #8b8b8b);}',
      '[data-enkeep-worker-label]{flex:1 1 auto;min-width:0;overflow:hidden;',
      'text-overflow:ellipsis;white-space:nowrap;}',
      '[data-enkeep-worker-empty]{padding:2px 8px 6px;font-size:12px;opacity:.6;}',
      // Distinct from the empty state on purpose: "接不到数据" and "确实没有外派"
      // used to render the same text, which made a broken bridge look healthy.
      '[data-enkeep-worker-error]{padding:2px 8px 6px;font-size:12px;opacity:.75;',
      'color:var(--dsw-alias-state-danger-primary, #d9534f);}',
      '@media (prefers-reduced-motion: reduce){',
      '[data-enkeep-worker-dot="ongoing"]{animation:none;}}',
      '[data-enkeep-activity-empty]{padding:10px 8px;font-size:12px;opacity:.7;text-align:center;}',
      // 工作区行与对话行完全同构：动作按钮 display:none 不占位，hover/聚焦才出现，
      // 这样每行平时的排版不被按钮挤压（此前用常驻 opacity 开关，占位会压缩标题）。
      // box-sizing:border-box 必须显式写：width:100% 叠 padding 时 content-box
      // 会让行比容器宽 4px，进而把整条侧栏顶出横向滚动条。
      '[data-enkeep-activity-workspace-row]{display:flex;align-items:center;width:100%;',
      'box-sizing:border-box;border-radius:6px;}',
      '[data-enkeep-activity-workspace]{display:flex;align-items:center;gap:8px;flex:1 1 auto;min-width:0;box-sizing:border-box;border:0;border-radius:6px;padding:5px 8px;background:transparent;color:inherit;cursor:pointer;font-size:12px;text-align:left;}',
      // 背景画在行容器而不是按钮上：对话行（[data-enkeep-activity-item]）就是这样，
      // 这样 hover 出现动作键、按钮收窄 20px 时，整行 244px 的背景仍然铺满。
      '[data-enkeep-activity-workspace-row]:hover{background:var(--dsw-alias-bg-layer-3);}',
      '[data-enkeep-activity-workspace-row][data-enkeep-current]{background:color-mix(in srgb, var(--dsw-alias-state-business-primary, #4c8bf5) 22%, transparent);}',
      '[data-enkeep-workspace-label]{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      // 所有头部按钮共用一个尺寸盒：22×22、15px SVG、无边框，保证视觉大小一致。
      '[data-enkeep-activity-action]{',
      'border:0;background:transparent;color:inherit;cursor:pointer;',
      'width:22px;height:22px;border-radius:6px;padding:0;',
      'display:inline-flex;align-items:center;justify-content:center;}',
      '[data-enkeep-activity-action]:hover:not(:disabled){',
      'background:var(--dsw-alias-bg-layer-3);}',
      '[data-enkeep-activity-action]:disabled{opacity:.45;cursor:default;}',
      '[data-enkeep-activity-item]{display:flex;align-items:center;width:100%;',
      'border-radius:6px;color:inherit;font-size:12px;}',
      '[data-enkeep-activity-item]:hover{background:var(--dsw-alias-bg-layer-3);}',
      // Main button owns the label/dot/badge; flex:1 keeps label ellipsis working.
      '[data-enkeep-activity-main]{display:flex;align-items:center;gap:8px;',
      'flex:1 1 auto;min-width:0;text-align:left;border:0;border-radius:6px;',
      'padding:5px 8px;background:transparent;color:inherit;cursor:pointer;',
      'font-size:12px;}',
      // Pinned row: ONLY a leading accent stripe. No full-row background —
      // that used to blend with the current-session row's 22% blue background
      // (and was overridden by it anyway when a row was both pinned+current).
      '[data-enkeep-activity-item][data-enkeep-pinned]{',
      'box-shadow:inset 2px 0 0 var(--dsw-alias-state-business-primary, #4c8bf5);}',
      // Row action buttons: display:none by default so they take NO horizontal
      // space — the label (flex:1) owns the full row and shows untruncated.
      // Official workspace rows do exactly this: .rowActions{display:none},
      // shown as inline-flex only on :hover / :focus-within. Using opacity:0
      // instead would keep the buttons occupying width and truncate the title.
      // 对话行与工作区行共用同一套动作按钮样式与显隐规则。
      '[data-enkeep-activity-row-actions]{display:none;align-items:center;gap:1px;',
      'flex:none;padding-right:4px;}',
      '[data-enkeep-activity-item]:hover [data-enkeep-activity-row-actions],',
      '[data-enkeep-activity-item]:focus-within [data-enkeep-activity-row-actions],',
      '[data-enkeep-activity-workspace-row]:hover [data-enkeep-activity-row-actions],',
      '[data-enkeep-activity-workspace-row]:focus-within [data-enkeep-activity-row-actions]{display:inline-flex;}',
      '[data-enkeep-row-action]{border:0;background:transparent;color:inherit;cursor:pointer;',
      'width:20px;height:20px;border-radius:5px;padding:0;',
      'display:inline-flex;align-items:center;justify-content:center;}',
      '[data-enkeep-row-action]:hover{background:var(--dsw-alias-bg-layer-4);}',
      '[data-enkeep-row-action][data-enkeep-row-pin]{color:var(--dsw-alias-state-business-primary, #4c8bf5);}',
      // 五种标识：运行中(绿实心+脉冲环) / 等待互动(琥珀空心环,静态) /
      // 完成未看(橙实心+光环) / 完成已看(灰实心) /
      // 当前对话(叠加高亮行背景色；当前通常也是运行中，故双重标识)。
      // 等待互动用空心环而非实心点，与同为琥珀色的「完成未看」在形状上区分，
      // 避免颜色混淆；且不带 animation——脉冲专属于真正在运行的 ongoing。
      '[data-enkeep-dot]{flex:0 0 auto;width:8px;height:8px;border-radius:50%;',
      'background:var(--dsw-alias-text-4, #8b8b8b);}',
      '[data-enkeep-dot="ongoing"]{background:var(--dsw-alias-state-success-primary, #35b37e);',
      'animation:enkeep-activity-pulse 1.6s ease-in-out infinite;}',
      '[data-enkeep-dot="awaiting"]{background:transparent;box-sizing:border-box;',
      'border:2px solid var(--dsw-alias-state-warn-label, #d89614);}',
      '[data-enkeep-dot="unread"]{background:var(--dsw-alias-state-warn-label, #d89614);',
      'box-shadow:0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-warn-label, #d89614) 25%, transparent);}',
      '[data-enkeep-dot="idle"]{background:var(--dsw-alias-text-4, #8b8b8b);}',
      '@keyframes enkeep-activity-pulse{',
      '0%,100%{box-shadow:0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-success-primary, #35b37e) 32%, transparent);}',
      '50%{box-shadow:0 0 0 5px color-mix(in srgb, var(--dsw-alias-state-success-primary, #35b37e) 4%, transparent);}}',
      '@media (prefers-reduced-motion: reduce){',
      '[data-enkeep-dot="ongoing"]{animation:none;}}',
      '[data-enkeep-activity-item][data-enkeep-current]{',
      'background:color-mix(in srgb, var(--dsw-alias-state-business-primary, #4c8bf5) 22%, transparent);}',
      '[data-enkeep-activity-label]{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      // 活动数跟在名字后：不参与 flex 伸缩，长名字先省略号、计数不被挤掉。
      '[data-enkeep-activity-count]{flex:none;opacity:.7;font-size:11px;white-space:nowrap;}',
      // 助手模式徽标「A」：不参与 flex 伸缩，低调次要色，不与状态圆点/高亮抢视觉。
      '[data-enkeep-assistant-badge]{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:13px;height:13px;padding:0 2px;border-radius:3px;background:var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08));color:var(--dsw-alias-label-tertiary, #999);font-size:9px;line-height:1;}',
      // Confirm / rename dialogs (centred over the viewport, above the bar).
      '[data-enkeep-modal-mask]{position:fixed;inset:0;z-index:1000;',
      'display:flex;align-items:center;justify-content:center;',
      'background:rgba(0,0,0,.45);pointer-events:auto;}',
      '[data-enkeep-modal]{width:min(360px,calc(100vw - 32px));',
      'display:flex;flex-direction:column;gap:12px;padding:16px;',
      'border:1px solid var(--dsw-alias-border-l3);border-radius:10px;',
      'background:var(--dsw-alias-bg-layer-2, #202124);color:inherit;',
      'box-shadow:0 12px 40px rgba(0,0,0,.5);font-size:13px;}',
      '[data-enkeep-modal] strong{font-size:14px;}',
      '[data-enkeep-modal] p{margin:0;line-height:1.6;opacity:.85;}',
      '[data-enkeep-modal-error]{color:var(--dsw-alias-state-error-primary, #d54941);opacity:1;}',
      '[data-enkeep-rename-input]{width:100%;box-sizing:border-box;padding:7px 9px;',
      'border:1px solid var(--dsw-alias-border-l3);border-radius:6px;',
      'background:var(--dsw-alias-bg-layer-1, #1a1b1c);color:inherit;font-size:13px;}',
      '[data-enkeep-modal-actions]{display:flex;justify-content:flex-end;gap:8px;}',
      '[data-enkeep-modal-actions] button{border:1px solid var(--dsw-alias-border-l3);',
      'background:transparent;color:inherit;cursor:pointer;border-radius:6px;',
      'padding:5px 12px;font-size:12px;}',
      '[data-enkeep-modal-actions] button:hover{background:var(--dsw-alias-bg-layer-3);}',
      '[data-enkeep-modal-actions] [data-enkeep-modal-primary]{',
      'background:var(--dsw-alias-state-business-primary, #4c8bf5);',
      'border-color:var(--dsw-alias-state-business-primary, #4c8bf5);color:#fff;}',
      '[data-enkeep-modal-actions] [data-enkeep-modal-primary]:hover{filter:brightness(1.08);}',
      // 技能行动作键：与对话/工作区行共用 [data-enkeep-row-action] 尺寸，
      // 显隐规则由行 hover / focus-within 触发。
      '[data-enkeep-skill-item]:hover [data-enkeep-activity-row-actions],',
      '[data-enkeep-skill-item]:focus-within [data-enkeep-activity-row-actions]{display:inline-flex;}',
      '[data-enkeep-icon-text]{font-size:12px;line-height:1;opacity:.7;}',
      // 查看技能：整块盖住右侧聊天区（与官方设置页同一形态——设置页也是替换
      // 中栏而不是弹小窗）；边界由布局的 _centerCol 实测，左栏依旧可操作。
      '[data-enkeep-viewer]{position:fixed;z-index:1000;display:flex;flex-direction:column;',
      'box-sizing:border-box;background:var(--dsw-alias-bg-base, #fff);',
      'border-left:1px solid var(--dsw-alias-border-l3);box-shadow:-10px 0 30px rgba(0,0,0,.06);}',
      '[data-enkeep-viewer-head]{flex:0 0 auto;display:flex;align-items:center;gap:12px;',
      'height:48px;box-sizing:border-box;padding:0 20px;',
      'border-bottom:1px solid var(--dsw-alias-border-l3);}',
      '[data-enkeep-viewer-title]{font-size:14px;font-weight:600;white-space:nowrap;}',
      '[data-enkeep-viewer-path]{flex:1 1 auto;min-width:0;font-size:12px;opacity:.6;',
      'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;',
      'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;}',
      '[data-enkeep-viewer-close]{flex:0 0 auto;border:0;background:transparent;color:inherit;',
      'cursor:pointer;width:28px;height:28px;border-radius:6px;font-size:18px;line-height:1;',
      'padding:0;display:inline-flex;align-items:center;justify-content:center;opacity:.65;}',
      '[data-enkeep-viewer-close]:hover{background:var(--dsw-alias-bg-layer-3);opacity:1;}',
      '[data-enkeep-viewer-body]{flex:1 1 auto;min-height:0;overflow:auto;',
      'padding:36px clamp(24px, 4.5vw, 72px) 64px;}',
      // 排版直接吃官方 markdown 的设计令牌（字号/行高/颜色/链接色/行内码底色），
      // 这样与聊天区的阅读观感一致，也自动跟随主题。宽度固定为 100%，让正文跟着
      // 右侧整块区域一起伸缩，不再出现居中的窄柱。
      '[data-enkeep-viewer-inner]{width:100%;max-width:none;margin:0;min-width:0;',
      'box-sizing:border-box;overflow-wrap:anywhere;font:var(--dsw-font-markdown-base);}',
      '[data-enkeep-viewer-inner] strong{font-weight:600;}',
      '[data-enkeep-viewer-inner] h1{font:var(--dsw-font-markdown-h1);margin:32px 0 16px;}',
      '[data-enkeep-viewer-inner] h2{font:var(--dsw-font-markdown-h2);margin:32px 0 16px;}',
      '[data-enkeep-viewer-inner] h3{font:var(--dsw-font-markdown-h3);margin:32px 0 16px;}',
      '[data-enkeep-viewer-inner] h4{font:var(--dsw-font-markdown-h4);margin:16px 0;}',
      '[data-enkeep-viewer-inner] :where(h5,h6){font:var(--dsw-font-markdown-base-strong);margin:16px 0;}',
      '[data-enkeep-viewer-inner] :where(h1,h2,h3,h4,h5,h6) strong{font-weight:inherit;}',
      '[data-enkeep-viewer-inner] p{margin:16px 0;}',
      '[data-enkeep-viewer-inner] a{color:var(--dsw-alias-link);font-weight:500;',
      'text-decoration:none;}',
      '[data-enkeep-viewer-inner] a:hover{text-decoration:underline dotted var(--dsw-alias-link);',
      'text-underline-offset:3px;}',
      '[data-enkeep-viewer-inner] :where(ul,ol){margin:16px 0;padding-left:18px;}',
      '[data-enkeep-viewer-inner] li:not(:first-child){margin-top:6px;}',
      '[data-enkeep-viewer-inner] li::marker{line-height:24px;color:var(--dsw-alias-label-secondary);}',
      '[data-enkeep-viewer-inner] blockquote{border-left:2px solid var(--dsw-alias-label-caption);',
      'margin:16px 0 0;padding-left:14px;}',
      '[data-enkeep-viewer-inner] hr{display:block;border:none;height:.5px;margin:32px 0;',
      'background:var(--dsw-alias-border-l2);}',
      '[data-enkeep-viewer-inner] pre{margin:16px 0;font-family:var(--ds-font-family-code);',
      'overflow:auto;}',
      '[data-enkeep-viewer-inner] :not(pre) > code{display:inline-flex;align-items:center;',
      'box-sizing:border-box;font-family:var(--ds-font-family-code);font-size:.875em;',
      'background-color:var(--dsw-alias-markdown-inline-code);',
      'border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm);',
      'padding:0 5px;}',
      '[data-enkeep-viewer-inner] table{border-collapse:collapse;max-width:100%;}',
      '[data-enkeep-viewer-inner] :where(th,td){border:1px solid var(--dsw-alias-border-l2);',
      'padding:6px 10px;text-align:left;}',
      '[data-enkeep-viewer-inner] > *:first-child{margin-top:0 !important;}',
      '[data-enkeep-viewer-inner] > *:last-child{margin-bottom:0 !important;}',
      '[data-enkeep-modal-path]{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;',
      'font-size:11px;line-height:1.5;opacity:.65;word-break:break-all;}',
      '[data-enkeep-modal-note]{font-size:12px;opacity:.75;}',
      '[data-enkeep-modal-danger-note]{font-size:12px;opacity:1;',
      'color:var(--dsw-alias-state-error-primary, #d54941);}',
      '[data-enkeep-modal-actions] [data-enkeep-modal-danger]{',
      'background:var(--dsw-alias-state-error-primary, #d54941);',
      'border-color:var(--dsw-alias-state-error-primary, #d54941);color:#fff;}',
      '[data-enkeep-modal-actions] button:disabled{opacity:.5;cursor:default;}',
      '[data-enkeep-skill-view-note]{font-size:12px;opacity:.7;}',
      '[data-enkeep-skill-view-raw]{margin:0;font-size:12px;white-space:pre-wrap;word-break:break-word;}',
      // 复制反馈：贴侧栏底部浮出，不打断输入、不弹窗。
      '[data-enkeep-copy-hint]{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);',
      'z-index:1001;padding:6px 12px;border-radius:8px;font-size:12px;pointer-events:none;',
      'background:var(--dsw-alias-bg-layer-4, rgba(32,33,36,.96));color:inherit;',
      'border:1px solid var(--dsw-alias-border-l3);box-shadow:0 8px 24px rgba(0,0,0,.35);}',
      '[data-enkeep-copy-hint][data-hint-ok]{color:var(--dsw-alias-state-success-primary, #35b37e);}',
    ].join('\n')

    function installActivityStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${ACTIVITY_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = ACTIVITY_STYLE_ID
      style.textContent = ACTIVITY_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // --- Last user prompt bar (输入框上方、input.dock 文档流内) --------------
    // 显示当前会话最后一条"用户自己发给 AI"的消息，回答很长、滚动很远之后
    // 仍能一眼看到上次的要求。形式完全参照 git 分支 chip：注册为
    // conversation.input.dock 的 additive list slot 条目，走正常文档流，
    // 与 git chip / 任务条由官方布局依次排列，永不重叠；宽度对齐 composer
    // 卡片（max-width: var(--dsh-composer-card-max-width) + margin:auto）。
    // MutationObserver 只读官方 DOM 文本、写自身 React state。
    const LASTPROMPT_STYLE_ID = 'enkeep-lastprompt'
    const LASTPROMPT_CSS = [
      // Wrapper occupies the slot's normal flow, left-aligned and centered like
      // .dsh-gpc (git chip). Width matches the composer input card.
      '[data-enkeep-lastprompt]{',
      'position:relative;display:flex;justify-content:flex-start;',
      'box-sizing:border-box;width:100%;max-width:var(--dsh-composer-card-max-width, 800px);',
      'margin:0 auto -2px;padding:0;pointer-events:auto;',
      '}',
      '[data-enkeep-lastprompt-inner]{',
      'display:flex;align-items:center;gap:10px;width:100%;box-sizing:border-box;',
      'padding:6px 12px;min-height:34px;border-radius:8px;',
      'border:1px solid var(--dsw-alias-border-l3);',
      'background:var(--dsw-alias-bg-layer-2, #2a2b2e);',
      'font-size:12px;line-height:1.4;}',
      '[data-enkeep-lastprompt-label]{flex:none;opacity:.72;white-space:nowrap;',
      'color:var(--dsw-alias-label-tertiary, #888);}',
      '[data-enkeep-lastprompt-text]{',
      'flex:1;min-width:0;color:var(--enkeep-fg, var(--dsw-alias-label-primary, #ddd));',
      // 文字区 flex:1 占满整行；按钮走 absolute 浮层、不进 flex 流，
      // 显现时也不挤压文字，断行/截断位置恒定。
      'display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;',
      'overflow:hidden;word-break:break-word;}',
      // Copy button: absolute overlay — stays OUT of the flex flow so showing it
      // never narrows/reflows the prompt text. Positioned against the relative
      // wrapper (L295); right:12px aligns with the inner row's right padding.
      '[data-enkeep-lastprompt-copy]{position:absolute;right:12px;top:50%;',
      'transform:translateY(-50%);display:none;align-items:center;gap:4px;',
      'padding:3px 8px;border:1px solid var(--dsw-alias-border-l3);border-radius:5px;',
      'background:var(--dsw-alias-bg-layer-1, #202124);color:var(--dsw-alias-label-secondary, #bbb);',
      'font-size:12px;line-height:1;cursor:pointer;white-space:nowrap;}',
      '[data-enkeep-lastprompt]:hover [data-enkeep-lastprompt-copy],',
      '[data-enkeep-lastprompt]:focus-within [data-enkeep-lastprompt-copy]{display:inline-flex;}',
      '[data-enkeep-lastprompt-copy]:hover{color:var(--enkeep-fg, var(--dsw-alias-label-primary, #eee));',
      'border-color:var(--dsw-alias-border-l2);}',
    ].join('\n')

    function installLastPromptStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${LASTPROMPT_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = LASTPROMPT_STYLE_ID
      style.textContent = LASTPROMPT_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // --- Requirements trigger + panel（输入框右侧，仿「常用词」）-------------
    // 双域：当前对话（会话投影 enkeep-requirements）+ 全局（GET/POST
    // /dsh-enkeep-requirements/global[/apply]）。触发按钮在 conversation.input.right
    // （order 29，28px），面板是 position:fixed 浮层，宽度跟随 composer 卡片。
    const REQUIREMENTS_STYLE_ID = 'enkeep-requirements'
    const REQUIREMENTS_CSS = [
      '.ekeep-req-root{position:relative;display:inline-flex;align-items:center;flex:none;color:var(--enkeep-fg, var(--dsw-alias-label-primary));}',
      '.ekeep-req-trigger{height:28px;min-width:28px;box-sizing:border-box;padding:0 7px;display:inline-flex;align-items:center;justify-content:center;gap:4px;border:none;border-radius:24px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;outline:none}',
      '.ekeep-req-trigger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.ekeep-req-trigger:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-border-l3)}',
      '.ekeep-req-triggerLabel{font-size:12px;line-height:1}',
      '.ekeep-req-badge{min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:16px}',
      '.ekeep-req-badgeZero{opacity:.45}',
      '.ekeep-req-panel{position:fixed;z-index:40;box-sizing:border-box;max-height:min(500px,calc(100vh - 120px));border:1px solid var(--dsw-alias-border-inverted);background:var(--dsw-alias-bg-layer-2);box-shadow:var(--dsw-shadow-lv3);color:var(--enkeep-fg, var(--dsw-alias-label-primary));--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);border-radius:12px;flex-direction:column;padding:4px;display:flex;overflow:hidden;animation:ekeep-req-slideUp .14s ease-out}',
      '@keyframes ekeep-req-slideUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}',
      '.ekeep-req-tabs{flex:none;display:flex;align-items:center;gap:2px;padding:2px 2px 4px}',
      '.ekeep-req-tab{height:26px;padding:0 10px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:26px;cursor:pointer;outline:none}',
      '.ekeep-req-tab:hover{color:var(--enkeep-fg, var(--dsw-alias-label-primary));background:var(--dsw-alias-interactive-bg-hover)}',
      '.ekeep-req-tab:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-border-l3)}',
      '.ekeep-req-tabActive{color:var(--enkeep-fg, var(--dsw-alias-label-primary));background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}',
      '.ekeep-req-list{list-style:none;margin:0;padding:0;flex:0 1 auto;min-height:0;max-height:340px;overflow-y:auto}',
      '.ekeep-req-row{display:flex;align-items:center;gap:4px;border-radius:8px;min-height:32px}',
      '.ekeep-req-row:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.ekeep-req-text{flex:auto;min-width:0;box-sizing:border-box;padding:6px 4px 6px 10px;font-size:13px;line-height:20px;word-break:break-word}',
      '.ekeep-req-actions{flex:none;display:inline-flex;align-items:center;gap:2px;opacity:0;transition:opacity .1s}',
      '.ekeep-req-row:hover .ekeep-req-actions,.ekeep-req-actions:focus-within{opacity:1}',
      '.ekeep-req-action{height:24px;padding:0 6px;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:24px;cursor:pointer}',
      '.ekeep-req-action:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--enkeep-fg, var(--dsw-alias-label-primary))}',
      '.ekeep-req-action:focus-visible{outline:2px solid var(--dsw-alias-border-l3);outline-offset:-2px}',
      '.ekeep-req-del:hover{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary)}',
      '.ekeep-req-empty{color:var(--dsw-alias-label-tertiary);padding:10px;font-size:13px;line-height:20px}',
      '.ekeep-req-input{flex:auto;min-width:0;box-sizing:border-box;height:28px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-specific-input-major);color:var(--enkeep-fg, var(--dsw-alias-label-primary));font-size:13px;line-height:20px;outline:none}',
      '.ekeep-req-input:focus{box-shadow:0 0 0 2px var(--dsw-alias-border-l3)}',
      '.ekeep-req-addRow{display:flex;align-items:center;gap:6px;padding:4px 2px;flex:none}',
      '.ekeep-req-confirm{flex:none;height:28px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-interactive-bg-hover);color:var(--enkeep-fg, var(--dsw-alias-label-primary));font-size:12px;font-weight:500;cursor:pointer}',
      '.ekeep-req-confirm:hover:not(:disabled){border-color:var(--dsw-alias-border-l3)}',
      '.ekeep-req-confirm:disabled{opacity:.5;cursor:default}',
      '.ekeep-req-error{padding:2px 4px;font-size:12px;color:var(--dsw-alias-state-danger-primary,#d9534f)}',
      '.ekeep-req-note{padding:2px 6px 4px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-caption)}',
    ].join('\n')


    function installRequirementsStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${REQUIREMENTS_STYLE_ID}"]`)
      if (existing) {
        // HMR/plugin reload can leave the previous build's stylesheet in place.
        // Same style id but different selector set would leave the new panel
        // unstyled, so refresh its text instead of skipping.
        existing.textContent = REQUIREMENTS_CSS
        return () => existing.remove()
      }
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = REQUIREMENTS_STYLE_ID
      style.textContent = REQUIREMENTS_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // --- Composer dock row -----------------------------------------------------
    // The dock is `conversation.input.dock`, the composer's bottom row (native
    // stats pills + ContextMeter). We no longer draw anything there — the prompt
    // list moved to the sidebar's 「提示词」 tab — but the row still needs to be
    // exactly as wide as the composer card, so this stylesheet stays.
    const CURRENT_STYLE_ID = 'enkeep-current'
    const CURRENT_CSS = [
      // Make the shared dock EXACTLY as wide as the composer card so the native
      // stats pills + ContextMeter (right) line up with the INPUT BOX's outer
      // edges on both ends. Important: native .uV2eYG_dock{max-width:100%} is
      // injected AFTER our stylesheet at equal
      // specificity, so without !important the dock falls back to root width
      // (~25px WIDER than the card), pushing both ends out ~12.5px — the
      // actual bug. box-sizing keeps width:100% total; native padding-top is
      // untouched. We only READ the width var -> width-vars stay read-only.
      '[data-composer-dock]{box-sizing:border-box;width:100%;max-width:var(--dsh-composer-card-max-width,100%)!important;}',
      // 提示词页签的行：与技能行同构（背景画在行容器上，动作键默认隐藏）。
      '[data-enkeep-prompt-item]{display:flex;align-items:center;width:100%;box-sizing:border-box;border-radius:6px;}',
      '[data-enkeep-prompt-item]:hover{background:var(--dsw-alias-bg-layer-3);}',
      '[data-enkeep-prompt-item]:hover [data-enkeep-activity-row-actions],',
      '[data-enkeep-prompt-item]:focus-within [data-enkeep-activity-row-actions]{display:inline-flex;}',
      '[data-enkeep-prompt-main]{display:flex;align-items:baseline;gap:8px;flex:1 1 auto;min-width:0;',
      'border:0;border-radius:6px;padding:5px 8px;background:transparent;color:inherit;cursor:pointer;',
      'font-size:12px;text-align:left;}',
      '[data-enkeep-prompt-name]{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '[data-enkeep-prompt-count]{flex:0 0 auto;font-size:11px;opacity:.55;}',
      '[data-enkeep-prompt-note]{padding:6px 8px;font-size:12px;opacity:.6;}',
      // 「＋」按钮与技能页的刷新键同为 20px 方块，字形单独放大才不会显得缩在角落。
      '[data-enkeep-prompt-add-glyph]{display:block;font-size:15px;line-height:1;}',
      // 提示词编辑面复用查看器的整块外壳与头部，只补表单自身。
      '[data-enkeep-editor-field]{display:flex;flex-direction:column;gap:6px;margin:0 0 16px;}',
      '[data-enkeep-editor-label]{font-size:12px;opacity:.65;}',
      '[data-enkeep-editor-input],[data-enkeep-editor-area]{box-sizing:border-box;width:100%;',
      'border:1px solid var(--enkeep-border, var(--dsw-alias-border-l3));border-radius:8px;',
      'background:var(--dsw-alias-bg-layer-1);color:inherit;font:inherit;font-size:14px;padding:8px 10px;}',
      '[data-enkeep-editor-input]:focus,[data-enkeep-editor-area]:focus{outline:2px solid var(--dsw-alias-border-l3);outline-offset:-1px;}',
      '[data-enkeep-editor-area]{min-height:220px;resize:vertical;line-height:1.6;}',
      '[data-enkeep-editor-error]{margin:0 0 12px;font-size:12px;color:var(--dsw-alias-state-danger-primary, #d9534f);}',
      // Alternate send button: absolute-positioned against the composer row
      // (container-type:inline-size establishes the containing block), sitting
      // flush to the LEFT of the native primary send button. Style mirrors the
      // native .primary: 34px blue circle, white icon, translateY(-2px).
      // right offset = row padding-right(8) + primary width(34) + gap(6) = 48px.
      '[data-enkeep-send-mode]{position:absolute;right:48px;bottom:6px;z-index:2;',
      'width:34px;height:34px;padding:0;border:none;border-radius:999px;',
      'display:grid;place-items:center;cursor:pointer;transform:translateY(-2px);',
      'background:var(--dsw-alias-button-info-fill);color:#fff;}',
      // When the native stop button appears (running + continuable subagent),
      // shift one more slot left (stop width 34 + gap 12) to avoid overlapping it.
      '[data-enkeep-send-mode][data-enkeep-send-shift="1"]{right:94px;}',
      // Give the model selector room so the floating button never covers it.
      // Only applies while our button exists (:has); otherwise leave native layout alone.
      // Target the ModelSelect root (the slot wrapper is display:contents) so we
      // don't change the wrapper's box type. 46px = button 34 + gap 12; shift=1 needs 92px.
      '[data-composer-card]:has([data-enkeep-send-mode]) [data-slot="conversation.input.model"] > *{margin-right:46px!important;}',
      '[data-composer-card]:has([data-enkeep-send-mode][data-enkeep-send-shift="1"]) [data-slot="conversation.input.model"] > *{margin-right:92px!important;}',
      '[data-enkeep-send-mode]:hover:not(:disabled){background:var(--dsw-alias-button-info-hover);}',
      '[data-enkeep-send-mode]:disabled{opacity:.4;cursor:default;}',
      '[data-enkeep-send-mode]:focus-visible{outline:2px solid var(--dsw-alias-border-l3);outline-offset:-2px;}',
      // Composer card corner: the native card is --dsw-radius-panel (28px), which is
      // very round. Soften it to --dsw-radius-lg (16px) to match the small-radius
      // language of our chips. Use the stable data-composer-card hook (no hash) and
      // !important because the native rule is a CSS-module class of equal specificity.
      // Covers the dashed workspace-trigger pseudo-element too. Read-only token use.
      '[data-composer-card]{border-radius:var(--dsw-radius-lg,16px)!important;}',
      '[data-composer-card]::after{border-radius:var(--dsw-radius-lg,16px)!important;}',
    ].join('\n')

    function installCurrentStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${CURRENT_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = CURRENT_STYLE_ID
      style.textContent = CURRENT_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // --- Header title CSS -----------------------------------------------------
    // Prefix the NATIVE current-session title with the workspace dir ("dir: ")
    // and enlarge it to 16px, keeping the native DSH title colour. No extra tag
    // is added to the header.
    // Target: the span immediately before the official lineage slot anchor in the
    // crumbs. That is the native "current" crumb (verified in the live DOM: the
    // anchor's previousElementSibling is span.wSkVaW_crumbCurrent). We key off the
    // official slot anchor, NOT a hash class, and only single :has() (nested :has
    // is invalid CSS). Subagent crumbs have a different structure and are not hit.
    // The prefix string itself lives in --enkeep-dir-prefix, written by HeaderTitle
    // as a quoted CSS string (content:var(...) needs a quoted value to render).
    // We deliberately do NOT register the lineage slot: it is kind:"single" and
    // @deepseek-ai/dsh-client-ui-subagent owns it — a second registration at the
    // same priority throws and kills the subagent entry at boot. No width vars.
    const HEADER_STYLE_ID = 'enkeep-header'
    const HDR_CRUMB = 'span:has(+ [data-slot="conversation.session.header.lineage"])'
    const HEADER_CSS = [
      // Enlarge the native current crumb while keeping its native colour/weight.
      // The native crumb has max-width:220px + text-overflow:ellipsis, which
      // truncates longer titles (and now the dir prefix too). The crumbs nav
      // already has overflow:hidden + min-width:0 on the flex chain, so lifting
      // the span cap won't break layout — it just stops hiding title text.
      HDR_CRUMB + '{',
      'font-size:16px;max-width:none;}',
      // Insert the workspace-dir prefix right before the native title text.
      HDR_CRUMB + '::before{',
      'content:var(--enkeep-dir-prefix,"");}',
    ].join('\n')

    function installHeaderStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${HEADER_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = HEADER_STYLE_ID
      style.textContent = HEADER_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // --- Compact header CSS: merge the native two header rows into one -------
    // Native header is a grid: title row (~y10) + tab row (~y50), 76px tall.
    // We compress it to 48px and absolutely position the tab strip right after
    // the title crumb using vars published by HeaderTitle; the actions band is
    // pushed right by the tab span so nothing overlaps. Every selector is scoped
    // to the conversation header via :has() on the stable lineage-slot anchor
    // (no hash classes, no bare globals). Vars carry fallbacks so a failed
    // measurement still leaves a sane single-row layout instead of a broken one.
    const COMPACT_HEADER_STYLE_ID = 'enkeep-header-compact'
    const HDR_CONTAINER = 'header:has([data-slot="conversation.session.header.lineage"])'
    const COMPACT_HEADER_CSS = [
      HDR_CONTAINER + '{',
      'position:relative;height:48px;min-height:48px;}',
      HDR_CONTAINER + ' [role="tablist"]{',
      'position:absolute;top:12px;left:var(--enkeep-tabs-left, 227px);z-index:5;}',
      HDR_CONTAINER + ' [class*="headerActions"]{',
      'margin-left:var(--enkeep-tabs-shift, 122px);}',
    ].join('\n')

    function installCompactHeaderStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${COMPACT_HEADER_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = COMPACT_HEADER_STYLE_ID
      style.textContent = COMPACT_HEADER_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // --- Stats dock: lift the composer's stats row into the header band ------
    // The row under the composer card (turn/step · tokens · context %) is drawn
    // by the official composer, so it cannot be re-instantiated inside the
    // header. We take it out of flow and pin it to the header's right band,
    // 8px left of the right-aligned button group. The offset is measured (see
    // startStatsDockMeasure) because the right sidebar narrows the column
    // (measured band left 1313 -> 693), which a static offset cannot follow.
    // The header is raised above the composer seat (z-index 7) so a growing
    // title may cover the row; official popovers (20 / 1100) stay above both.
    // Plan + acceptance numbers: docs/DOCK-STATS-TO-HEADER-PLAN.md.
    const STATS_DOCK_STYLE_ID = 'enkeep-stats-dock'
    // Gate: only relocate while the row fits left of the right band. When the
    // chat column is too narrow (right sidebar open on a small window) the row
    // stays in the composer instead of hanging off the viewport's left edge.
    const STATS_DOCK_ON = 'html[data-enkeep-surface][data-enkeep-stats-dock="on"]'
    const STATS_DOCK_CSS = [
      // The header paints above the relocated row (so a growing title covers
      // it) but must not swallow its clicks: make the header's own boxes
      // hit-test transparent and re-enable only the interactive leaves. The
      // empty band between the title cluster and the right button group then
      // passes clicks through to the stats row underneath.
      // NOTE: HDR_CONTAINER matches only while the subagent-owned lineage slot
      // exists. If that slot disappears, these rules no-op: the row still moves
      // but the header keeps its own stacking, i.e. the row paints above the
      // title instead of the other way round (degraded, never broken).
      STATS_DOCK_ON + ' ' + HDR_CONTAINER + '{z-index:8;pointer-events:none;}',
      STATS_DOCK_ON + ' ' + HDR_CONTAINER + ' [class*="wSkVaW_titleRow"],',
      STATS_DOCK_ON + ' ' + HDR_CONTAINER + ' [class*="wSkVaW_titleCluster"]{pointer-events:none;}',
      STATS_DOCK_ON + ' ' + HDR_CONTAINER + ' [class*="wSkVaW_tabs"],',
      STATS_DOCK_ON + ' ' + HDR_CONTAINER + ' [class*="wSkVaW_crumbs"],',
      STATS_DOCK_ON + ' ' + HDR_CONTAINER + ' [class*="wSkVaW_headerActions"],',
      STATS_DOCK_ON + ' ' + HDR_CONTAINER + ' [class*="wSkVaW_headerUtilities"],',
      STATS_DOCK_ON + ' ' + HDR_CONTAINER + ' [class*="wSkVaW_headerCorner"]{pointer-events:auto;}',
      STATS_DOCK_ON + ' [class*="uV2eYG_dock"]{',
      'position:fixed;',
      'top:var(--enkeep-stats-top, 16px);',
      'right:var(--enkeep-stats-right, 135px);',
      'left:auto;bottom:auto;',
      'width:max-content;max-width:calc(100vw - 96px);',
      'padding:0;margin:0;',
      'z-index:0;',
      'justify-content:flex-end;',
      'white-space:nowrap;',
      'pointer-events:auto;}',
    ].join('\n')

    function installStatsDockStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${STATS_DOCK_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = STATS_DOCK_STYLE_ID
      style.textContent = STATS_DOCK_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // --- Stats dock measurement ---------------------------------------------
    // Publishes --enkeep-stats-right (viewport right edge - band left + 8px)
    // and --enkeep-stats-top (band centre - row height / 2) on <html>.
    // Re-measures on window resize, on the header's ResizeObserver (right
    // sidebar toggle) and whenever React replaces the header or the row.
    // The header may appear after this effect runs (boot, hero -> session), so
    // a bounded rAF retry waits for it instead of giving up on frame one.
    function startStatsDockMeasure() {
      if (typeof document === 'undefined' || typeof window === 'undefined') return () => {}
      const root = document.documentElement
      let stopped = false
      let raf = 0
      let settle = 0
      let tries = 0
      // Last measured content width of the row (fallback 410 = measured 1440).
      // While the gate is off the row is back in flow (width = card width), so
      // the previous value is reused to decide when it fits again.
      let contentWidth = 410
      let header = null
      let band = null
      let dock = null
      let headerObserver = null
      let dockObserver = null
      let watcher = null

      const headerOf = () => document.querySelector('header[class*="wSkVaW_header"]')
      const bandOf = (node) => (node ? node.querySelector('[class*="wSkVaW_headerUtilities"]') : null)
      const dockOf = () => document.querySelector('[class*="uV2eYG_dock"]')

      const rebind = () => {
        const nextHeader = headerOf()
        if (nextHeader !== header) {
          header = nextHeader
          if (headerObserver) { headerObserver.disconnect(); headerObserver = null }
          if (header && typeof ResizeObserver === 'function') {
            headerObserver = new ResizeObserver(schedule)
            headerObserver.observe(header)
          }
        }
        band = bandOf(header)
        const nextDock = dockOf()
        if (nextDock !== dock) {
          dock = nextDock
          if (dockObserver) { dockObserver.disconnect(); dockObserver = null }
          if (dock && typeof ResizeObserver === 'function') {
            dockObserver = new ResizeObserver(schedule)
            dockObserver.observe(dock)
          }
        }
      }

      const measure = () => {
        if (stopped) return
        rebind()
        if (!band || !dock) return
        const bandRect = band.getBoundingClientRect()
        if (!bandRect.width) return
        const on = root.getAttribute('data-enkeep-stats-dock') === 'on'
        const dockRect = dock.getBoundingClientRect()
        if (on && dockRect.width) contentWidth = dockRect.width
        const headerRect = header ? header.getBoundingClientRect() : { left: 0 }
        // 24px tolerance: a couple of pixels into the sidebar (right sidebar
        // open at 1440) must not flip the row back to the bottom.
        const fits = contentWidth <= (bandRect.left - 8 - headerRect.left) + 24
        if (fits !== on) {
          root.setAttribute('data-enkeep-stats-dock', fits ? 'on' : 'off')
          schedule()
          return
        }
        if (!fits) return
        // clientWidth (not innerWidth) so a document-level scrollbar — if one
        // ever appears — cannot bias the offset by its width.
        const right = document.documentElement.clientWidth - bandRect.left + 8
        const top = bandRect.top + bandRect.height / 2 - dockRect.height / 2
        root.style.setProperty('--enkeep-stats-right', right.toFixed(1) + 'px')
        root.style.setProperty('--enkeep-stats-top', top.toFixed(1) + 'px')
      }

      function schedule() {
        if (stopped) return
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; measure() })
        // The app re-lays out a frame or two after a viewport resize; measure
        // once more after the transition settles so no stale offset sticks.
        if (settle) clearTimeout(settle)
        settle = setTimeout(() => { settle = 0; measure() }, 220)
      }

      const ensure = () => {
        if (stopped) return
        rebind()
        if (band && dock) { measure(); return }
        if (tries++ < 600) raf = requestAnimationFrame(() => { raf = 0; ensure() })
      }

      window.addEventListener('resize', schedule)
      if (typeof MutationObserver === 'function') {
        watcher = new MutationObserver(() => {
          if (stopped) return
          if (header && header.isConnected && band && band.isConnected && dock && dock.isConnected) return
          schedule()
        })
        watcher.observe(root, { childList: true, subtree: true })
      }
      ensure()

      return () => {
        stopped = true
        if (raf) cancelAnimationFrame(raf)
        if (settle) clearTimeout(settle)
        if (headerObserver) headerObserver.disconnect()
        if (dockObserver) dockObserver.disconnect()
        if (watcher) watcher.disconnect()
        window.removeEventListener('resize', schedule)
        root.removeAttribute('data-enkeep-stats-dock')
        root.style.removeProperty('--enkeep-stats-right')
        root.style.removeProperty('--enkeep-stats-top')
      }
    }

    // --- Common words panel CSS (ported from dsh-wordbox, renamed prefix) -----
    // Prefix ekeep-w- so it can never collide with cwbx_* / data-enkeep-*.
    // NOTE: width isolation — the panel only ever reads the composer card rect
    // and writes its OWN inline style; it never touches the chat width vars.
    const WORDS_STYLE_ID = 'enkeep-words'
    const WORDS_CSS = [
      '.ekeep-w-root{position:relative;display:inline-flex;align-items:center;flex:none;color:var(--enkeep-fg, var(--dsw-alias-label-primary));}',
      '.ekeep-w-trigger{height:28px;min-width:28px;box-sizing:border-box;padding:0 7px;display:inline-flex;align-items:center;justify-content:center;gap:3px;border:none;border-radius:24px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;outline:none}',
      '.ekeep-w-trigger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.ekeep-w-trigger:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-border-l3)}',
      '.ekeep-w-chevron{color:var(--dsw-alias-label-caption);transition:transform .12s}',
      '.ekeep-w-chevronOpen{transform:rotate(180deg)}',
      '.ekeep-w-panel{position:fixed;z-index:40;box-sizing:border-box;max-height:min(500px,calc(100vh - 120px));border:1px solid var(--dsw-alias-border-inverted);background:var(--dsw-alias-bg-layer-2);box-shadow:var(--dsw-shadow-lv3);color:var(--enkeep-fg, var(--dsw-alias-label-primary));--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);border-radius:12px;flex-direction:column;padding:4px;display:flex;overflow:hidden;animation:ekeep-w-slideUp .14s ease-out}',
      '@keyframes ekeep-w-slideUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}',
      '.ekeep-w-list{list-style:none;margin:0;padding:0;flex:0 1 auto;min-height:0;max-height:340px;overflow-y:auto}',
      '.ekeep-w-row{display:flex;align-items:center;gap:4px;border-radius:8px;min-height:34px}',
      '.ekeep-w-row:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.ekeep-w-word{flex:auto;min-width:0;box-sizing:border-box;height:34px;padding:7px 4px 7px 10px;border:none;background:transparent;color:var(--enkeep-fg, var(--dsw-alias-label-primary));text-align:left;font-size:13px;line-height:20px;cursor:pointer;overflow:hidden}',
      '.ekeep-w-wordText{display:inline-block;white-space:nowrap;vertical-align:top;transition:transform .25s ease-out}',
      '.ekeep-w-word:focus-visible{outline:2px solid var(--dsw-alias-border-l3);outline-offset:-2px;border-radius:8px}',
      '.ekeep-w-del{flex:none;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;font-size:14px;line-height:1;opacity:0;transition:opacity .1s}',
      '.ekeep-w-row:hover .ekeep-w-del,.ekeep-w-del:focus-visible{opacity:1}',
      '.ekeep-w-del:hover{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary)}',
      '.ekeep-w-del:focus-visible{outline:2px solid var(--dsw-alias-border-l3);outline-offset:-2px}',
      '.ekeep-w-toGlobal{flex:none;width:24px;height:24px;display:inline-flex;align-items:center;justify-content:center;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;opacity:0;transition:opacity .1s}',
      '.ekeep-w-row:hover .ekeep-w-toGlobal,.ekeep-w-toGlobal:focus-visible{opacity:1}',
      '.ekeep-w-toGlobal:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--enkeep-fg, var(--dsw-alias-label-primary))}',
      '.ekeep-w-toGlobal:focus-visible{outline:2px solid var(--dsw-alias-border-l3);outline-offset:-2px}',
      '.ekeep-w-empty{color:var(--dsw-alias-label-tertiary);padding:10px;font-size:13px;line-height:20px}',
      '.ekeep-w-addRow{display:flex;align-items:center;gap:6px;padding:4px 2px;flex:none}',
      '.ekeep-w-addInput{flex:auto;min-width:0;box-sizing:border-box;height:28px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-specific-input-major);color:var(--enkeep-fg, var(--dsw-alias-label-primary));font-size:13px;line-height:20px;outline:none}',
      '.ekeep-w-addInput:focus{box-shadow:0 0 0 2px var(--dsw-alias-border-l3)}',
      '.ekeep-w-addConfirm{flex:none;height:28px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-interactive-bg-hover);color:var(--enkeep-fg, var(--dsw-alias-label-primary));font-size:12px;font-weight:500;cursor:pointer}',
      '.ekeep-w-addConfirm:hover:not(:disabled){border-color:var(--dsw-alias-border-l3)}',
      '.ekeep-w-addConfirm:disabled{opacity:.5;cursor:default}',
      '.ekeep-w-actions{flex:none;display:flex;align-items:center;gap:6px;padding:2px 2px 2px}',
      '.ekeep-w-add{height:24px;padding:0 8px;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:24px;cursor:pointer;margin-right:auto}',
      '.ekeep-w-add:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.ekeep-w-modes{flex:none;display:inline-flex;align-items:center;gap:2px}',
      '.ekeep-w-mode{height:22px;padding:0 5px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:22px;cursor:pointer;outline:none}',
      '.ekeep-w-mode:hover{color:var(--enkeep-fg, var(--dsw-alias-label-primary));background:var(--dsw-alias-interactive-bg-hover)}',
      '.ekeep-w-mode:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-border-l3)}',
      '.ekeep-w-modeActive{color:var(--enkeep-fg, var(--dsw-alias-label-primary));background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}',
      // Skill quick-pick: an independent tab/section inside the word panel.
      '.ekeep-w-views{flex:none;display:inline-flex;align-items:center;gap:2px}',
      '.ekeep-w-view{height:22px;padding:0 8px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:22px;cursor:pointer;outline:none}',
      '.ekeep-w-view:hover{color:var(--enkeep-fg, var(--dsw-alias-label-primary));background:var(--dsw-alias-interactive-bg-hover)}',
      '.ekeep-w-view:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-border-l3)}',
      '.ekeep-w-viewActive{color:var(--enkeep-fg, var(--dsw-alias-label-primary));background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}',
      '.ekeep-w-skillName{flex:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:20px;color:var(--enkeep-fg, var(--dsw-alias-label-primary));padding:7px 4px 7px 10px}',
      '.ekeep-w-skillDesc{flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:20px;color:var(--dsw-alias-label-caption)}',
      '.ekeep-w-fav{flex:none;height:24px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:22px;cursor:pointer}',
      '.ekeep-w-fav:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--enkeep-fg, var(--dsw-alias-label-primary))}',
      '.ekeep-w-fav:disabled{opacity:.5;cursor:default}',
      '.ekeep-w-skillTools{flex:none;display:inline-flex;align-items:center;gap:4px}',
      // Settings-page editor (prefix ekeep-p-). Keyword single-line + body multi-line textarea.
      '.ekeep-p-wrap{display:flex;flex-direction:column;gap:8px;}',
      '.ekeep-p-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
      '.ekeep-p-btn{height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-interactive-bg-hover);color:var(--enkeep-fg, var(--dsw-alias-label-primary));font-size:12px;cursor:pointer;}',
      '.ekeep-p-btn:hover:not(:disabled){border-color:var(--dsw-alias-border-l3)}',
      '.ekeep-p-btn:disabled{opacity:.5;cursor:default}',
      '.ekeep-p-btnPrimary{background:var(--dsw-alias-state-business-primary,#4c8bf5);color:#fff;border-color:transparent;}',
      '.ekeep-p-count{font-size:12px;color:var(--dsw-alias-label-tertiary);}',
      '.ekeep-p-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;max-height:60vh;overflow-y:auto;}',
      '.ekeep-p-row{display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;}',
      '.ekeep-p-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}',
      '.ekeep-p-kw{font-size:13px;font-weight:600;color:var(--enkeep-fg, var(--dsw-alias-label-primary));overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.ekeep-p-prev{font-size:12px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.ekeep-p-uses{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);}',
      '.ekeep-p-acts{flex:none;display:flex;align-items:center;gap:4px;}',
      '.ekeep-p-mini{height:22px;padding:0 7px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;}',
      '.ekeep-p-mini:hover{background:var(--dsw-alias-interactive-bg-hover);}',
      '.ekeep-p-miniDanger:hover{color:var(--dsw-alias-state-error-primary);}',
      '.ekeep-p-edit{display:flex;flex-direction:column;gap:6px;padding:8px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;}',
      '.ekeep-p-input,.ekeep-p-textarea{box-sizing:border-box;width:100%;padding:6px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-specific-input-major);color:var(--enkeep-fg, var(--dsw-alias-label-primary));font-size:13px;line-height:1.5;outline:none;resize:vertical;}',
      '.ekeep-p-input{height:30px;}',
      '.ekeep-p-textarea{min-height:120px;max-height:50vh;}',
      '.ekeep-p-input:focus,.ekeep-p-textarea:focus{box-shadow:0 0 0 2px var(--dsw-alias-border-l3)}',
      '.ekeep-p-fieldlabel{font-size:12px;color:var(--dsw-alias-label-secondary);}',
      '.ekeep-p-dup{font-size:12px;color:var(--dsw-alias-state-warn-label,#d89614);}',
      '.ekeep-p-empty{font-size:12px;color:var(--dsw-alias-label-tertiary);padding:8px 0;}',
      // Settings panel shell: side tab bar + full-width pane + close button.
      '.ekeep-set-root{display:flex;flex-direction:column;width:100%;height:100%;min-height:0;box-sizing:border-box;padding:0 16px 16px;color:var(--enkeep-fg, var(--dsw-alias-label-primary));}',
      '.ekeep-set-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:4px 0 12px;}',
      '.ekeep-set-title{font-size:16px;font-weight:600;color:var(--enkeep-fg, var(--dsw-alias-label-primary));}',
      '.ekeep-set-close{flex:none;width:30px;height:30px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:16px;line-height:1;cursor:pointer;}',
      '.ekeep-set-close:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--enkeep-fg, var(--dsw-alias-label-primary));}',
      '.ekeep-set-close:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-border-l3);outline:none;}',
      '.ekeep-set-body{display:flex;flex-direction:row;gap:16px;width:100%;min-height:0;flex:1;overflow:hidden;color:var(--enkeep-fg, var(--dsw-alias-label-primary));}',
      '.ekeep-set-tabs{flex:0 0 auto;display:flex;flex-direction:column;align-items:stretch;gap:4px;min-width:112px;padding-right:12px;border-right:1px solid var(--dsw-alias-border-l2);}',
      '.ekeep-set-tab{display:block;width:100%;text-align:left;padding:8px 12px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:18px;cursor:pointer;white-space:nowrap;}',
      '.ekeep-set-tab:hover{background:var(--dsw-alias-interactive-bg-hover);}',
      '.ekeep-set-tabActive{background:var(--dsw-alias-interactive-bg-hover);color:var(--enkeep-fg, var(--dsw-alias-label-primary));border-color:var(--dsw-alias-border-l2);font-weight:600;}',
      '.ekeep-set-tab:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-border-l3);outline:none;}',
      '.ekeep-set-pane{flex:1 1 auto;min-width:0;min-height:0;width:100%;display:flex;flex-direction:column;}',
      // In the center panel the prompt editor fills the remaining height and its
      // list scrolls inside the page instead of being capped at 60vh.
      '.ekeep-set-pane>.ekeep-p-wrap{flex:1 1 auto;min-height:0;}',
      '.ekeep-set-pane>.ekeep-p-wrap>.ekeep-p-list{flex:1 1 auto;min-height:0;max-height:none;}',
    ].join('\n')

    function installWordsStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${WORDS_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = WORDS_STYLE_ID
      style.textContent = WORDS_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // --- git-panel split handle (optional cross-plugin enhancement) ----------
    // Zero-dependency enhancement of the third-party dsh-git-panel if it happens
    // to be mounted. Every selector is scoped under `.dsh-gp` (the git-panel root),
    // so with git-panel absent these rules match nothing and are inert. The height
    // variable is written ONLY on the `.dsh-gp` element — never on :root/body — so
    // no other plugin is affected. See docs/GIT-PANEL-SPLIT-PLAN.md.
    const GITPANEL_STYLE_ID = 'enkeep-gitpanel-split'
    const GITPANEL_SPLIT_KEY = 'dsh.enkeep.gp.topH.v1'
    const GITPANEL_SPLIT_CLASS = 'enkeep-gp-split'
    const GITPANEL_TOP_H_VAR = '--enkeep-gp-top-h'
    const GITPANEL_MIN_PX = 120 // keep both the changes list and the body at least this tall
    const GITPANEL_CSS = [
      '.dsh-gp .dsh-gp-write{position:relative;}',
      // Subtle grip on the write/body divider: hidden by default, fades in as a
      // thin neutral line only while the pointer is near, stays visible while dragging.
      '.dsh-gp .dsh-gp-write::after{content:"";position:absolute;left:20%;right:20%;bottom:-2px;',
      'height:4px;border-radius:2px;cursor:row-resize;touch-action:none;z-index:7;',
      'background:var(--muted,#888);opacity:0;transition:opacity .12s ease;}',
      '.dsh-gp-write:hover::after,.dsh-gp.enkeep-gp-dragging .dsh-gp-write::after{opacity:.55;}',
      // Only when a split height is committed does the layout switch to a fixed
      // top band; default (no var) keeps git-panel's exact native layout.
      `.dsh-gp.${GITPANEL_SPLIT_CLASS} .dsh-gp-write{`,
      `height:var(${GITPANEL_TOP_H_VAR},auto);flex:none;min-height:0;overflow:hidden;}`,
      `.dsh-gp.${GITPANEL_SPLIT_CLASS} .dsh-gp-changes{`,
      'flex:1 1 auto;min-height:0;overflow-y:auto;}',
      // Lift git-panel's own per-group 140px caps so the file lists actually grow
      // with the top band; the changes container above absorbs the scrolling.
      `.dsh-gp.${GITPANEL_SPLIT_CLASS} .dsh-gp-changes-list{max-height:none;}`,
      `.dsh-gp.${GITPANEL_SPLIT_CLASS} .dsh-gp-changes-pre{max-height:none;}`,
      `.dsh-gp.${GITPANEL_SPLIT_CLASS} .dsh-gp-body{flex:1 1 auto;min-height:0;overflow:auto;}`,
    ].join('\n')

    function installGitPanelStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${GITPANEL_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = GITPANEL_STYLE_ID
      style.textContent = GITPANEL_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // Find the mounted git-panel root, wire up a row-resize drag on the divider,
    // and restore a saved height. Returns a disposer that removes every listener
    // it added. Absent panel / missing DOM APIs -> no-op, no throw.
    function setupGitPanelSplit() {
      if (typeof document === 'undefined' || typeof MutationObserver !== 'function') return () => {}
      let gp = null
      let detachPanel = null
      let disposeObserver = null

      const readSaved = () => {
        try {
          const raw = localStorage.getItem(GITPANEL_SPLIT_KEY)
          const n = raw === null ? NaN : Number(raw)
          return Number.isFinite(n) && n >= GITPANEL_MIN_PX ? n : null
        } catch (e) { return null }
      }
      const clamp = (px, max) => Math.min(Math.max(px, GITPANEL_MIN_PX), Math.max(GITPANEL_MIN_PX, max))
      const applyHeight = (root, px) => {
        try {
          root.classList.add(GITPANEL_SPLIT_CLASS)
          root.style.setProperty(GITPANEL_TOP_H_VAR, Math.round(px) + 'px')
        } catch (e) { /* ignore */ }
      }
      const resetHeight = (root) => {
        try {
          root.classList.remove(GITPANEL_SPLIT_CLASS)
          root.style.removeProperty(GITPANEL_TOP_H_VAR)
          localStorage.removeItem(GITPANEL_SPLIT_KEY)
        } catch (e) { /* ignore */ }
      }
      const maxTopFor = (root) => {
        // available height = current top + bottom bands; leave MIN at the bottom
        const write = root.querySelector('.dsh-gp-write')
        const body = root.querySelector('.dsh-gp-body')
        const top = write ? write.getBoundingClientRect().height : 0
        const bottom = body ? body.getBoundingClientRect().height : 0
        // This is the drag CEILING, not a clamp against MIN. Passing MIN as
        // clamp's 2nd arg forced the max down to 120px, so every drag snapped
        // to the minimum and the band appeared stuck. Just floor it at MIN.
        return Math.max(top + bottom - GITPANEL_MIN_PX, GITPANEL_MIN_PX)
      }

      const bindPanel = (root) => {
        const onDown = (e) => {
          try {
            if (e.button !== 0) return
            const write = root.querySelector('.dsh-gp-write')
            if (!write) return
            const rect = write.getBoundingClientRect()
            // grip is at the bottom edge; only start a drag near that line (generous hit zone)
            if (Math.abs(e.clientY - rect.bottom) > 14) return
            const startY = e.clientY
            const startTop = rect.height
            const max = maxTopFor(root)
            e.preventDefault()
            e.stopPropagation()
            root.classList.add('enkeep-gp-dragging')
            const onMove = (ev) => {
              applyHeight(root, clamp(startTop + (ev.clientY - startY), max))
            }
            const onUp = () => {
              window.removeEventListener('pointermove', onMove)
              window.removeEventListener('pointerup', onUp)
              root.classList.remove('enkeep-gp-dragging')
              try { localStorage.setItem(GITPANEL_SPLIT_KEY, root.style.getPropertyValue(GITPANEL_TOP_H_VAR)) } catch (err) { /* ignore */ }
            }
            window.addEventListener('pointermove', onMove)
            window.addEventListener('pointerup', onUp)
          } catch (err) { /* ignore */ }
        }
        const onDouble = (e) => {
          try {
            const write = root.querySelector('.dsh-gp-write')
            if (!write) return
            const rect = write.getBoundingClientRect()
            if (Math.abs(e.clientY - rect.bottom) > 14) return
            e.preventDefault()
            e.stopPropagation()
            resetHeight(root)
          } catch (err) { /* ignore */ }
        }
        root.addEventListener('pointerdown', onDown)
        root.addEventListener('dblclick', onDouble)
        // restore once the panel is laid out (rAF so getBoundingClientRect is valid)
        const saved = readSaved()
        if (saved !== null) {
          try {
            requestAnimationFrame(() => {
              if (root.isConnected) applyHeight(root, clamp(saved, maxTopFor(root)))
            })
          } catch (err) { applyHeight(root, saved) }
        }
        return () => {
          try {
            root.removeEventListener('pointerdown', onDown)
            root.removeEventListener('dblclick', onDouble)
            root.classList.remove('enkeep-gp-dragging')
          } catch (err) { /* ignore */ }
        }
      }

      const sync = () => {
        try {
          const found = document.querySelector('.dsh-gp')
          if (found === gp) return
          if (detachPanel) { detachPanel(); detachPanel = null }
          gp = found
          if (gp) detachPanel = bindPanel(gp)
        } catch (err) { /* ignore */ }
      }

      try {
        const observer = new MutationObserver(sync)
        observer.observe(document.body || document.documentElement, { childList: true, subtree: true })
        disposeObserver = () => observer.disconnect()
      } catch (err) { disposeObserver = null }
      sync()

      return () => {
        if (disposeObserver) disposeObserver()
        if (detachPanel) detachPanel()
        gp = null
        detachPanel = null
      }
    }

    // --- Activity selection (pure) -------------------------------------------
    // 三类命中任一即入选：N 小时内更新 / 运行中 / 未读完成(completionUnread)。
    // 排除 blank、subagent 子行、归档会话。返回按 id 字典序排列的有限列表（顺序恒定）。
    // 普通会话列表最多显示的条数：默认 20，可被设置页 activityItemLimit 覆盖。
    // 置顶会话不计入这个名额（置顶全部显示，普通区单独截 N）。
    // 筛选/排序逻辑：活动时间窗入选 + 按 id 字典序（静态） + 置顶优先。
    const DEFAULT_ITEM_LIMIT = 20
    const clampItemLimit = (n) => Number.isFinite(n) ? Math.max(1, Math.min(200, Math.trunc(n))) : DEFAULT_ITEM_LIMIT
    // 外派子树每条父对话的显示上限默认 10（与上方会话数互不影响）。
    const DEFAULT_DISPATCH_LIMIT = 10
    const clampDispatchLimit = (n) => Number.isFinite(n) ? Math.max(1, Math.min(200, Math.trunc(n))) : DEFAULT_DISPATCH_LIMIT
    function dirName(cwd) {
      if (!cwd) return ''
      const parts = String(cwd).replace(/[\\/]+$/, '').split(/[\\/]/)
      return parts[parts.length - 1] || ''
    }
    // Shared label for the activity list item and the composer current-session
    // chip: "dir: title", falling back to dir / displayTitle / id when no title.
    function sessionLabel(row, id) {
      const dir = dirName(row && row.cwd)
      const title = row && row.title && row.title.trim()
      return title ? (dir ? dir + ': ' + title : title) : (dir || (row && row.displayTitle) || id)
    }
    // 外派子树专用显示名：dsh-assistant 给 worker 会话生成的
    // title 固定带 "任务 " 前缀（index.js:740），sessionLabel 又拼了 "目录名: "，
    // 侧栏空间窄、前缀无意义，只保留任务描述正文。没有该前缀的历史/改名会话
    // 原样显示；title 为空时回退 sessionLabel（保留目录名/displayTitle/id）。
    // 仅作用于显示文本，不改底层 session title、不影响上区 sessionLabel。
    function dispatchLabel(row, id) {
      const title = (row && row.title && row.title.trim()) || ''
      return title.replace(/^\s*任务\s+/, '') || title || sessionLabel(row, id)
    }
    // 外派（assistant worker）会话识别。必须与 dsh-assistant 的约定保持一致：
    // 主判据是会话 id 前缀 da-worker-（同步、冷启动可用）；预设为辅助判据，
    // 防御 id 规则变化。字段缺失时用可选链安全降级为"仅前缀"。
    // 注意：这里只判"是否外派会话"；当前/置顶例外在 selectActivity 内处理。
    function isAssistantWorkerSession(id, row) {
      if (!id) return false
      if (id.startsWith('da-worker-')) return true
      const preset = row && row.projectionValues && row.projectionValues.agentPreset
      return preset === 'dsh-assistant-worker'
    }
    // `pinnedList` 是**有序**的置顶数组：[0] = 最近置顶，末尾 = 最早置顶。
    // 顺序即用户手动置顶的先后意图（togglePin 每次把新置顶插到最前），
    // 因此置顶区按这个索引排序；普通区仍按 id 字典序（见下方 byIdOrder）。
    function selectActivity(sessions, statuses, archivedIds, hours, now, pinnedList, itemLimit, activeDerived) {
      const byId = (sessions && sessions.byId) || {}
      const ids = (sessions && sessions.ids) || []
      const archived = archivedIds || new Set()
      // 兼容旧调用：传 Set 时退化为无顺序（rank 全部相同），行为回到字典序。
      const pinnedOrder = Array.isArray(pinnedList) ? pinnedList : []
      const pinned = Array.isArray(pinnedList) ? new Set(pinnedList) : (pinnedList || new Set())
      const pinnedRank = new Map(pinnedOrder.map((id, index) => [id, index]))
      const winMs = hours * 3600 * 1000
      // 当前对话：与工作区侧栏高亮同一数据源——mainView 保留引用数 > 0。
      let current = undefined
      for (const id of ids) {
        const row = byId[id]
        if (row && ((row.retainedBy && row.retainedBy.mainView) || 0) > 0) { current = id; break }
      }
      const out = []
      for (const id of ids) {
        const row = byId[id]
        if (!row || row.blank) continue
        if (row.origin === 'subagent') continue
        if (archived.has && archived.has(id)) continue
        const st = (statuses && statuses.get) ? statuses.get(id) : undefined
        const running = (st && st.running !== undefined) ? st.running : row.running
        const unread = !!(st && st.completionUnread === true)
        // 等待用户交互（审批/提问/计划审查）是独立于 running 的官方状态：
        // 此时会话语义上已暂停，但 running 可能仍为 true。漏读它会误画绿脉冲。
        const awaiting = !!(st && st.pendingInteraction !== undefined)
        // 活跃派生任务：主会话自身可能已停（running=false），但仍有 worker 在跑。
        // 数据源是 dsh-assistant 的只读 ?all=1 映射；只认 active/waiting > 0。
        const d = (activeDerived && activeDerived[id]) || null
        const hasActiveDerived = !!(d && ((d.active > 0) || (d.waiting > 0)))
        const recent = (now - (row.updatedAt || 0)) <= winMs
        const isPinned = pinned.has(id)
        // 归档/subagent/blank 已在上面剔除（归档优先：即使置顶也不显示）。
        // 置顶会话锁定常显；等待互动、有活跃派生的会话即使超时也保留——都需要用户注意。
        if (!running && !unread && !recent && !isPinned && !awaiting && !hasActiveDerived) continue
        // state 决定圆点：等待互动 > 运行中 > 完成未看 > 有活跃派生 > 完成已看(未超时)。
        // 只把原本会是 idle 的行提升为 ongoing；awaiting/ongoing/unread 一律不被覆盖。
        // current 是叠加维度（当前通常也是运行中），单独标记。
        const state = awaiting ? 'awaiting' : (running ? 'ongoing' : (unread ? 'unread' : (hasActiveDerived ? 'ongoing' : 'idle')))
        // rawTitle is the actual session title (no directory prefix) — used by the
        // rename dialog so editing never bakes "dir: " into the stored title.
        const rawTitle = (row.title && row.title.trim()) || row.displayTitle || id
        // 外派会话只在助手对话行的子树里展示，不进上区对话列表——
        // 上区是纯助手/普通对话，避免点外派后上区多出一条、或误把它当主对话。
        // current 沿用上面按 retainedBy.mainView 推出的值，不引入新的全局状态。
        const isCurrent = id === current
        const isWorker = isAssistantWorkerSession(id, row)
        const dispatch = isWorker && !isPinned && !isCurrent
        // 行名后只显示一个活动数：助手模式=外派活跃派生数；其他模式=运行中的直接子智能体数（只一层）。
        // 子智能体判定与 dsh-client-ui-subagent 同构：statuses.running ?? byId.running，不递归孙级。
        const isAssistantRow = !!(row.projectionValues && row.projectionValues.agentPreset === 'dsh-assistant-main')
        let activityCount, countKind
        if (isAssistantRow) {
          activityCount = d ? d.active : 0
          countKind = 'dispatch'
        } else {
          const proj = (sessions && sessions.projectionsBySession && sessions.projectionsBySession[id]) || null
          const catalog = (proj && proj.values && proj.values.subagentCatalog) || []
          let n = 0
          for (const entry of catalog) {
            if (!entry) continue
            const st2 = statuses && statuses.get ? statuses.get(entry.id) : undefined
            const childRunning = (st2 && st2.running !== undefined) ? st2.running : !!(byId[entry.id] && byId[entry.id].running)
            if (childRunning === true) n++
          }
          activityCount = n
          countKind = 'subagents'
        }
        // 置顶顺序索引：[0] 最上。非置顶为 Infinity（只用于置顶区排序，普通区不读）。
        const rank = isPinned ? pinnedRank.get(id) : undefined
        out.push({ id, state, awaiting, current: isCurrent, pinned: isPinned, pinnedRank: rank === undefined ? Infinity : rank, dispatch, isWorker, activeDerived: hasActiveDerived, derivedCounts: d, activityCount, countKind, label: sessionLabel(row, id), rawTitle, updatedAt: row.updatedAt || 0 })
      }
      // 排序分两段：置顶区在前，普通区在后。
      //  - 置顶区按用户置顶顺序（pinnedList 索引，最近置顶在最上）——
      //    这是手动排序意图，只在用户点置顶时变，不随 updatedAt 自动变。
      //  - 普通区按最后活动时间倒序（最近活动在最上），再取前 limit 条：
      //    「选人」和「展示」用同一个键，所以刚建/刚聊过的会话一定排在最上。
      //    曾经有过「选人按 updatedAt、展示按静态 id」的版本（为了消除自动重排），
      //    但 id 是 session-<随机 UUID>、不编码时间，结果新会话被丢进随机位置、
      //    常常落到列表底部（用户反馈为缺陷），故改回时间序。
      // current / activeDerived 只作高亮/徽标/状态显示，不参与排序。
      const byIdOrder = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0
      const byPinnedOrder = (a, b) => (a.pinnedRank - b.pinnedRank) || byIdOrder(a, b)
      const byUpdatedAtDesc = (a, b) => (b.updatedAt - a.updatedAt) || byIdOrder(a, b)
      // per-Tab 截断：先按 dispatch 分成两组，每组各自
      // "置顶优先 + 置顶序/时间序"，再对普通区截 N —— 每组 = 置顶数 + N。
      // 置顶会话不再占用普通名额：旧的"置顶也计入 N"会把活跃会话挤出列表
      // （置顶 10 个时第 3 位的活跃会话被截断），这正是要修的缺陷。
      const limit = clampItemLimit(itemLimit)
      const take = (rows) => {
        const pinnedRows = rows.filter((r) => r.pinned).sort(byPinnedOrder)
        // 非置顶区：按最后活动倒序取前 limit 条，顺序即展示顺序（不再二次排序）。
        const normalRows = rows.filter((r) => !r.pinned).sort(byUpdatedAtDesc).slice(0, limit)
        return pinnedRows.concat(normalRows)
      }
      return {
        // 上区只留非外派会话。置顶的外派会话例外放行：dispatch 组要求
        // `isWorker && !isPinned`，若这里也按 !isWorker 剔除，置顶的 da-worker
        // 会从上下两区同时消失（既不在上区，也不算 dispatch）。
        conversations: take(out.filter((r) => !r.isWorker || r.pinned)),
        dispatch: take(out.filter((r) => r.dispatch)),
        // Derived current (retainedBy.mainView > 0) is published for the lower
        // panel's selection reconciliation; the two groups above are untouched.
        current,
      }
    }

    // Uniform header icons: one viewBox + stroke width for every glyph, so the
    // add-workspace / settings / row-action buttons look the same size.
    function HeaderIcon({ kind }) {
      const common = {
        width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: false,
      }
      if (kind === 'workspace') return h('svg', common,
        h('path', { d: 'M3 3h10v10H3z' }), h('path', { d: 'M8 5.5v5M5.5 8h5' }))
      if (kind === 'settings') return h('svg', common,
        h('path', { d: 'M2 4h12M2 8h12M2 12h12' }),
        h('circle', { cx: 5, cy: 4, r: 1.6, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 11, cy: 8, r: 1.6, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 7, cy: 12, r: 1.6, fill: 'currentColor', stroke: 'none' }))
      // Row action icons (rename / archive / pin / unpin) — same visual box.
      if (kind === 'rename') return h('svg', common,
        h('path', { d: 'M11.5 2.5l2 2L6 12l-2.5.5L4 10z' }), h('path', { d: 'M10 4l2 2' }))
      if (kind === 'archive') return h('svg', common,
        h('path', { d: 'M2.5 4.5h11v2h-11z' }), h('path', { d: 'M3.5 6.5v6h9v-6' }), h('path', { d: 'M6.5 9h3' }))
      if (kind === 'pin') return h('svg', common,
        h('path', { d: 'M6 2h4l-1 4 2 2v1H5V8l2-2z' }), h('path', { d: 'M8 9v4' }))
      if (kind === 'unpin') return h('svg', common,
        h('path', { d: 'M6 2h4l-1 4 2 2v1H5V8l2-2z' }), h('path', { d: 'M8 9v4' }),
        h('path', { d: 'M2.5 13.5l11-11', stroke: 'currentColor' }))
      if (kind === 'delete') return h('svg', common,
        h('path', { d: 'M3.5 4.5h9' }), h('path', { d: 'M6 4.5V3h4v1.5' }),
        h('path', { d: 'M4.5 4.5l.6 8h5.8l.6-8' }), h('path', { d: 'M6.8 7v3.5M9.2 7v3.5' }))
      return null
    }

    // 官方「新会话」按钮的图标：14×14、视框 16 的对话气泡 + 加号，描边 1.3。
    // 直接沿用官方路径，保证两个新建入口与官方按钮是同一套图形语言。
    function NewSessionIcon() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
        'aria-hidden': true, focusable: false, strokeWidth: 1.3,
      },
        h('path', {
          d: 'M2.37091 11.2501C1.58745 9.89288 1.32067 8.29835 1.61969 6.76006C1.91872 5.22177 2.76342 3.8433 3.99826 2.87846C5.2331 1.91362 6.77494 1.42737 8.33988 1.50925C9.90482 1.59113 11.3875 2.23562 12.5149 3.32406C13.6425 4.41269 14.3387 5.87206 14.4754 7.4334C14.612 8.99474 14.18 10.5529 13.2587 11.8209C12.3375 13.0888 10.9891 13.9813 9.46194 14.3337C8.18691 14.628 6.85895 14.5294 5.64989 14.0605C5.1712 13.8748 4.76962 13.4932 4.26534 13.3967C3.67413 13.2835 2.95257 13.5598 2.03794 14.3337',
          stroke: 'currentColor',
        }),
        h('path', { d: 'M8 5V11', stroke: 'currentColor' }),
        h('path', { d: 'M5 8H11', stroke: 'currentColor' }))
    }

    // Header prefix driver. Mounted via an (empty-render) actions-slot registration
    // only to obtain reactive useSessions/sessionId; it writes the workspace-dir
    // prefix into --enkeep-dir-prefix, which HEADER_CSS consumes to prefix the
    // native current crumb. Renders nothing into the header itself (the crumb is
    // restyled in place by CSS). Blank sessions clear the prefix.
    // Known limit: the var is global, so with two split panes on DIFFERENT
    // workspaces the last-mounted pane wins and both crumbs show one prefix.
    // Same-workspace splits (the common case) are unaffected; a per-crumb fix
    // would require imperative DOM writes on native nodes, so we keep this simple.
    function HeaderTitle({ useSessions, sessionId }) {
      const row = typeof useSessions === 'function'
        ? useSessions((s) => (sessionId === void 0 ? void 0 : (s && s.byId) ? s.byId[sessionId] : undefined))
        : void 0
      const dir = (row && !row.blank) ? dirName(row.cwd) : ''
      const prefix = dir ? dir + ': ' : ''
      React.useEffect(() => {
        if (typeof document === 'undefined') return
        // content:var() needs a quoted CSS string; JSON.stringify handles escaping.
        document.documentElement.style.setProperty('--enkeep-dir-prefix', JSON.stringify(prefix))
      }, [prefix])

      // Compact-header layout driver: measure the native title crumb's right edge
      // and the tab strip's content span, then publish them as CSS vars for the
      // compact CSS. Only READS official DOM; never mutates React-owned nodes.
      // getBoundingClientRect() is viewport-based, while CSS left is relative to
      // the containing block (header, made position:relative by compact CSS), so
      // we subtract header.left — otherwise tabs land 280px too far right.
      React.useLayoutEffect(() => {
        if (typeof document === 'undefined') return () => {}
        const root = document.documentElement
        let raf = 0
        let ro = null
        let mo = null
        let tries = 0
        const clear = () => {
          root.style.removeProperty('--enkeep-tabs-left')
          root.style.removeProperty('--enkeep-tabs-shift')
        }
        const measure = () => {
          const crumb = document.querySelector(HDR_CRUMB)
          const header = crumb && crumb.closest('header')
          const tabs = header && header.querySelector('[role="tablist"]')
          const allTabs = tabs ? [...tabs.querySelectorAll('[role="tab"]')] : null
          // Ignore hidden tabs (e.g. trajectory when developer tools are off);
          // a display:none tab has a zero rect and would make the span negative.
          const tabEls = allTabs ? allTabs.filter((t) => t.getBoundingClientRect().width > 0) : null
          if (!crumb || !header || !tabs || !tabEls || !tabEls.length) { clear(); return }
          const first = tabEls[0].getBoundingClientRect()
          const last = tabEls[tabEls.length - 1].getBoundingClientRect()
          // CSS absolute left is relative to the containing block's PADDING box,
          // whose left = header border-box left + padding-left. Subtract both —
          // using only header.left leaves the strip padding-left (20px) too far right.
          const headerPad = parseFloat(getComputedStyle(header).paddingLeft) || 0
          // Match the title→tab gap to the official inter-tab gap (column-gap,
          // normally 36px). tabs' own padding-left already contributes 8px, so
          // add (gap - tabPadLeft) to shift the strip right by the remainder.
          const tabPad = parseFloat(getComputedStyle(tabs).paddingLeft) || 0
          const gap = parseFloat(getComputedStyle(tabs).columnGap) || 36
          const lead = Math.max(0, gap - tabPad)
          const left = Math.round(crumb.getBoundingClientRect().right - header.getBoundingClientRect().left - headerPad + lead)
          // Span is stable whether tabs are block/absolute; push actions by the
          // same lead so tabs→actions keeps the same breathing room as title→tab.
          const shift = Math.round(last.right - first.left) + 34 + lead
          root.style.setProperty('--enkeep-tabs-left', left + 'px')
          root.style.setProperty('--enkeep-tabs-shift', shift + 'px')
        }
        const schedule = () => { if (raf) cancelAnimationFrame(raf); raf = requestAnimationFrame(measure) }
        const setup = () => {
          const crumb = document.querySelector(HDR_CRUMB)
          const header = crumb && crumb.closest('header')
          const tabs = header && header.querySelector('[role="tablist"]')
          if (!crumb || !header || !tabs) {
            if (tries++ < 60) raf = requestAnimationFrame(setup)
            return
          }
          measure()
          if (typeof ResizeObserver !== 'undefined') {
            ro = new ResizeObserver(schedule)
            ro.observe(tabs)
            ro.observe(header)
          }
          if (typeof MutationObserver !== 'undefined') {
            mo = new MutationObserver(schedule)
            mo.observe(crumb, { childList: true, characterData: true, subtree: true })
          }
        }
        raf = requestAnimationFrame(setup)
        return () => {
          if (raf) cancelAnimationFrame(raf)
          if (ro) ro.disconnect()
          if (mo) mo.disconnect()
          clear()
        }
      }, [])
      return null
    }

    // --- Header task-stats chip (dsh-assistant derived tasks) ----------------
    // Additive, read-only summary of the CURRENT session's derived tasks. Data
    // comes from dsh-assistant's soft-mounted GET /dsh-assistant-tasks/stats
    // behind a custom header. Soft constraint (plan decision 4b): the client
    // only ever sends its own props.sessionId — never a target from config or
    // UI; the route itself is public and unauthenticated.
    const TASKSTATS_URL = '/dsh-assistant-tasks/stats'
    const TASKSTATS_HEADER = 'x-dsh-assistant-stats'
    const TASKSTATS_POLL_MS = 5000
    const TASKSTATS_STYLE_ID = 'enkeep-task-stats'
    const TASKSTATS_CSS = [
      // Narrow-window hardening (A14): the chip may shrink below its text width
      // instead of pushing crumbs out; the label ellipsizes on ONE line so the
      // 24px height / no-wrap predicate still holds. title= keeps full text.
      '[data-enkeep-taskstats]{display:inline-flex;align-items:center;flex:0 1 auto;min-width:0;',
      'height:24px;box-sizing:border-box;padding:0 8px;border-radius:12px;',
      'background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));',
      'color:var(--dsw-alias-label-secondary);font-size:12px;line-height:24px;',
      'white-space:nowrap;max-width:100%;overflow:hidden;}',
      '[data-enkeep-taskstats-label]{min-width:0;overflow:hidden;text-overflow:ellipsis;',
      'white-space:nowrap;}',
      '[data-enkeep-taskstats-dot]{width:6px;height:6px;border-radius:50%;',
      'background:#3fb950;flex:none;margin-right:5px;}',
    ].join('\n')

    function installTaskStatsStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${TASKSTATS_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = TASKSTATS_STYLE_ID
      style.textContent = TASKSTATS_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    // Factory-scope store: single-flight (one request in flight at a time),
    // seq guard (stale responses never overwrite a newer value), AbortController
    // for unmount/hide. These are shared by all mounted chips on purpose.
    const taskStatsSeq = { n: 0 }
    const taskStatsInFlight = { ctrl: null }
    const EMPTY_TASK_STATS = { active: 0, waiting: 0, ended24h: 0, hasStats: false }

    async function fetchTaskStats(sessionId, signal) {
      try {
        const q = sessionId ? ('?sessionId=' + encodeURIComponent(sessionId)) : ''
        const res = await fetch(TASKSTATS_URL + q, {
          headers: { [TASKSTATS_HEADER]: '1' },
          cache: 'no-store',   // 5s polling: never let an HTTP cache freeze the counts
          signal,
        })
        if (!res || !res.ok) return EMPTY_TASK_STATS
        const data = await res.json()
        if (!data || typeof data !== 'object') return EMPTY_TASK_STATS
        const n = (v) => Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0
        const active = n(data.active), waiting = n(data.waiting), ended24h = n(data.ended24h)
        return { active, waiting, ended24h, hasStats: active > 0 || waiting > 0 || ended24h > 0 }
      } catch (e) {
        // AbortError (hide/unmount) and fetch failure / 404 both degrade to hidden.
        // No error logging: assistant being absent is a supported state (A15).
        return EMPTY_TASK_STATS
      }
    }

    function AssistantTaskStats({ sessionId }) {
      const [stats, setStats] = React.useState(EMPTY_TASK_STATS)
      React.useEffect(() => {
        if (typeof document === 'undefined' || typeof fetch !== 'function') return () => {}
        let disposed = false
        let timer = null
        let ownCtrl = null

        const tick = async () => {
          if (disposed || taskStatsInFlight.ctrl) return  // single flight
          const seq = ++taskStatsSeq.n
          const ctrl = new AbortController()
          taskStatsInFlight.ctrl = ctrl
          ownCtrl = ctrl
          const data = await fetchTaskStats(sessionId, ctrl.signal)
          if (taskStatsInFlight.ctrl === ctrl) taskStatsInFlight.ctrl = null
          if (!disposed && seq === taskStatsSeq.n) setStats(data)  // seqRef guard
        }

        const onVisible = () => {
          if (typeof document === 'undefined') return
          if (document.hidden) {
            if (timer) { clearInterval(timer); timer = null }
            if (ownCtrl) { ownCtrl.abort(); ownCtrl = null }
          } else {
            tick()  // refresh immediately when the page becomes visible
            if (!timer) timer = setInterval(tick, TASKSTATS_POLL_MS)
          }
        }

        tick()  // first fetch on mount
        if (!document.hidden && !timer) timer = setInterval(tick, TASKSTATS_POLL_MS)
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          disposed = true
          if (timer) { clearInterval(timer); timer = null }
          if (ownCtrl) { ownCtrl.abort(); ownCtrl = null }
          document.removeEventListener('visibilitychange', onVisible)
        }
      }, [sessionId])

      // Decision 4c: hide only when ALL three counts are 0 (no grey "0").
      if (!stats.hasStats) return null
      const label = '派生任务 活跃' + stats.active + ' · 待决' + stats.waiting + ' · 近24h终态' + stats.ended24h
      return h('span', {
        'data-enkeep-taskstats': true,
        title: label,   // full text stays available when the label ellipsizes
      },
        stats.active > 0 ? h('span', { 'data-enkeep-taskstats-dot': true }) : null,
        h('span', { 'data-enkeep-taskstats-label': true }, label))
    }

    // --- Active-derived sessions store (read-only ?all=1 stats) ---------------
    // One factory-scope singleton shared by every ActivityList: a single 5s poll
    // fetches per-source-session ACTIVE derived-task counts, so an assistant row
    // whose own agent stopped can still show as ongoing while its workers run.
    // Same single-flight / seq / abort / visibility discipline as AssistantTaskStats.
    const DERIVED_ALL_URL = '/dsh-assistant-tasks/stats?all=1'
    const derivedAllSeq = { n: 0 }
    const derivedAllInFlight = { ctrl: null }
    const EMPTY_DERIVED = { sessions: {} }

    function createDerivedActivityStore() {
      let state = EMPTY_DERIVED
      const listeners = new Set()
      const getSnapshot = () => state
      const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
      const commit = (next) => { state = next; for (const fn of listeners) fn() }

      async function fetchAll(signal) {
        try {
          const res = await fetch(DERIVED_ALL_URL, {
            headers: { [TASKSTATS_HEADER]: '1' }, cache: 'no-store', signal,
          })
          if (!res || !res.ok) return EMPTY_DERIVED
          const data = await res.json()
          if (!data || data.ok !== true || !data.sessions || typeof data.sessions !== 'object' || Array.isArray(data.sessions)) return EMPTY_DERIVED
          const sessions = {}
          for (const sid of Object.keys(data.sessions)) {
            const row = data.sessions[sid]
            if (!row || typeof row !== 'object') continue
            const active = Number.isFinite(row.active) ? Math.max(0, Math.trunc(row.active)) : 0
            const waiting = Number.isFinite(row.waiting) ? Math.max(0, Math.trunc(row.waiting)) : 0
            if (active > 0 || waiting > 0) sessions[sid] = { active, waiting }
          }
          return { sessions }
        } catch (e) {
          // Abort / 404 / assistant absent → no highlight (supported state).
          return EMPTY_DERIVED
        }
      }

      let started = false
      const start = () => {
        if (started || typeof document === 'undefined' || typeof fetch !== 'function') return () => {}
        started = true
        let timer = null
        let ownCtrl = null
        let disposed = false
        const tick = async () => {
          if (disposed || derivedAllInFlight.ctrl) return  // single flight
          const seq = ++derivedAllSeq.n
          const ctrl = new AbortController()
          derivedAllInFlight.ctrl = ctrl
          ownCtrl = ctrl
          const data = await fetchAll(ctrl.signal)
          if (derivedAllInFlight.ctrl === ctrl) derivedAllInFlight.ctrl = null
          if (!disposed && seq === derivedAllSeq.n) commit(data)
        }
        const onVisible = () => {
          if (document.hidden) {
            if (timer) { clearInterval(timer); timer = null }
            if (ownCtrl) { ownCtrl.abort(); ownCtrl = null }
          } else {
            tick()
            if (!timer) timer = setInterval(tick, TASKSTATS_POLL_MS)
          }
        }
        tick()  // first fetch on mount
        if (!document.hidden && !timer) timer = setInterval(tick, TASKSTATS_POLL_MS)
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          disposed = true
          if (timer) { clearInterval(timer); timer = null }
          if (ownCtrl) { ownCtrl.abort(); ownCtrl = null }
          document.removeEventListener('visibilitychange', onVisible)
          started = false
        }
      }
      return { subscribe, getSnapshot, start }
    }

    // --- Worker subtree: read-only sessions bridge ---------------------------
    // Data comes from dsh-assistant's soft-mounted GET /dsh-assistant-tasks/sessions
    // behind a custom header. The fetch helper is shared; single-flight / seq /
    // abort live per WorkerSubtree instance (see below) because the subtree is
    // mounted under a conversation row, not in one fixed panel.
    const DISPATCH_SESSIONS_URL = '/dsh-assistant-tasks/sessions'
    const DISPATCH_SESSIONS_HEADER = 'x-dsh-assistant-sessions'

    async function fetchDispatchSessions(selectedId, signal) {
      try {
        const res = await fetch(DISPATCH_SESSIONS_URL + '?sessionId=' + encodeURIComponent(selectedId), {
          headers: { [DISPATCH_SESSIONS_HEADER]: '1' },
          cache: 'no-store',
          signal,
        })
        // 404 means dsh-assistant is not mounted: this conversation really has no
        // dispatch, which is not a failure worth surfacing as an error.
        if (res && res.status === 404) return { ids: [], failed: false }
        if (!res || !res.ok) return { ids: [], failed: true }
        const data = await res.json()
        if (!data || data.ok !== true || !Array.isArray(data.workerSessionIds)) {
          return { ids: [], failed: true }
        }
        return {
          ids: data.workerSessionIds.filter((id) => typeof id === 'string' && id.length > 0),
          failed: false,
        }
      } catch (e) {
        // An abort is us replacing the request, not a failure; anything else is.
        if ((e && e.name === 'AbortError') || (signal && signal.aborted)) return { ids: [], failed: false }
        return { ids: [], failed: true }
      }
    }

    // Inline worker subtree: rendered directly under the assistant conversation
    // row that is currently selected, so derived (dispatched) sessions appear as
    // a tree under their parent instead of in a detached panel at the bottom.
    // Data comes from dsh-assistant's soft-mounted
    // GET /dsh-assistant-tasks/sessions behind a custom header. Single-flight is
    // per instance via local refs — a shared module-level controller would make
    // two subtrees abort each other.
    function WorkerSubtree({ parentId, sessions, statuses, archivedIds, dispatchLimit,
      activeWorkerId, onOpenWorker }) {
      // Issue ④: sessions/statuses snapshots are subscribed ONCE in ActivityList
      // and passed down. A child re-renders together with its parent, so the
      // cross-render result is identical without two extra (s)=>s subscriptions.
      const [workerIds, setWorkerIds] = React.useState([])
      const [failed, setFailed] = React.useState(false)
      // `loaded` distinguishes "first paint, nothing fetched yet" from "fetched,
      // genuinely empty" — without it the empty state flashes on every mount.
      const [loaded, setLoaded] = React.useState(false)
      const [fetchNonce, setFetchNonce] = React.useState(0)
      const seqRef = React.useRef(0)
      const ctrlRef = React.useRef(null)

      // A new parent must not inherit the previous parent's rows or error state.
      React.useEffect(() => {
        setLoaded(false)
        setFailed(false)
      }, [parentId])

      React.useEffect(() => {
        if (!parentId) { setWorkerIds([]); setLoaded(true); return () => {} }
        let disposed = false
        const seq = ++seqRef.current
        if (ctrlRef.current) { try { ctrlRef.current.abort() } catch {} }
        const ctrl = new AbortController()
        ctrlRef.current = ctrl
        ;(async () => {
          const data = await fetchDispatchSessions(parentId, ctrl.signal)
          if (ctrlRef.current === ctrl) ctrlRef.current = null
          // Two gates: alive + newest seq (a newer fetch for another parent wins).
          if (disposed || seq !== seqRef.current) return
          setWorkerIds(data.ids)
          setFailed(data.failed)
          setLoaded(true)
        })()
        return () => {
          disposed = true
          try { ctrl.abort() } catch {}
          if (ctrlRef.current === ctrl) ctrlRef.current = null
        }
      }, [parentId, fetchNonce])

      // Background worker creation/termination: visible-only 5s polling with NO
      // initial tick (the fetch effect above already runs on mount). The tick
      // only bumps the nonce; that effect owns single-flight / seq / abort.
      React.useEffect(() => {
        if (typeof document === 'undefined') return () => {}
        let timer = null
        const tick = () => setFetchNonce((n) => n + 1)
        const onVisible = () => {
          if (document.hidden) {
            if (timer) { clearInterval(timer); timer = null }
          } else {
            tick()
            if (!timer) timer = setInterval(tick, 5000)
          }
        }
        if (!document.hidden) timer = setInterval(tick, 5000)
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          if (timer) { clearInterval(timer); timer = null }
          document.removeEventListener('visibilitychange', onVisible)
        }
      }, [])

      const byId = (sessions && sessions.byId) || {}
      const archived = archivedIds || new Set()
      // 先收集全部有效外派行（带 updatedAt），按最后活动时间倒序排序后再按独立上限
      // 截断——显示的是「最近活动」的 N 个，而不是接口返回顺序的前 N 个。
      const allRows = []
      for (const id of workerIds) {
        if (typeof id !== 'string' || !id) continue
        const row = byId[id]
        if (!row || row.blank || row.origin === 'subagent' || archived.has(id)) continue
        // Same dot logic as selectActivity (kept inline so the upper group's
        // filtering/sorting/truncation semantics stay byte-for-byte unchanged).
        const st = statuses && statuses.get ? statuses.get(id) : undefined
        const running = (st && st.running !== undefined) ? st.running : row.running
        const unread = !!(st && st.completionUnread === true)
        const awaiting = !!(st && st.pendingInteraction !== undefined)
        const state = awaiting ? 'awaiting' : (running ? 'ongoing' : (unread ? 'unread' : 'idle'))
        allRows.push({ id, state, label: dispatchLabel(row, id), updatedAt: row.updatedAt || 0 })
      }
      allRows.sort((a, b) => (b.updatedAt - a.updatedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      const rows = allRows.slice(0, clampDispatchLimit(dispatchLimit))

      // Nothing fetched yet: render nothing rather than flashing "暂无外派对话".
      if (!loaded) return null
      if (failed) return h('div', { 'data-enkeep-worker-error': true }, '外派列表读取失败，稍后自动重试')
      if (!rows.length) return h('div', { 'data-enkeep-worker-empty': true }, '暂无外派对话')
      return h('div', { 'data-enkeep-worker-list': true }, rows.map((it) =>
        h('button', {
          key: it.id,
          type: 'button',
          'data-enkeep-worker-item': true,
          'data-enkeep-worker-current': it.id === activeWorkerId ? true : undefined,
          title: it.label,
          onClick: () => onOpenWorker(it.id),
        },
          h('span', { 'data-enkeep-worker-dot': it.state }),
          h('span', { 'data-enkeep-worker-label': true }, it.label))))
    }

    /**
     * AlternateSendButton — one button that submits the mode OPPOSITE to the
     * configured busy-Enter preference, placed beside the native Send button so
     * the two buttons together cover queue and steer without touching config.
     *
     * `busyEnter` is read from the official settings form ('ui-conversation'):
     *   queue (default) -> this button steers ("插话发送")
     *   steer           -> this button queues ("排队发送")
     * The native primary button uses `busyEnter` for plain Enter, so the two are
     * complementary. Submit rides the session shell (the same object the native
     * Send button drives), resolved from the public session service in the
     * input.right slot entry's inject — never the bar's private `keyboard` face.
     */
    function AlternateSendButton({ shell, busyEnter, useInput, useSessionStatus, useSession, sessionId }) {
      if (!shell || typeof shell.submit !== 'function') return null
      const mode = busyEnter === 'steer' ? 'queue' : 'steer'
      const label = mode === 'steer' ? '插话发送' : '排队发送'
      const input = typeof useInput === 'function' ? useInput((s) => s) : undefined
      const statuses = typeof useSessionStatus === 'function' ? useSessionStatus((s) => s) : undefined
      const st = statuses && typeof statuses.get === 'function' && sessionId !== void 0 ? statuses.get(sessionId) : undefined
      const running = !!(st && st.running === true)
      // Steer is unavailable for non-continuable subagents (official :18827:
      // steeringAvailable = subagent === null || subagent.address.mode === 'continuable').
      // useSession is a root standard hook, so it is reachable in session slots.
      const session = typeof useSession === 'function' ? useSession((s) => s) : undefined
      const subagent = session ? session.subagent : undefined
      const steeringAvailable = subagent == null || (subagent.address && subagent.address.mode === 'continuable')
      // The native stop button's gate is `interruptible = running && continuable`
      // (official :18950/:19089), where continuable = subagent?.address.mode ===
      // "continuable" (:18818) — FALSE for the primary session (subagent === null).
      // Keep it distinct from steeringAvailable: using the latter here would
      // wrongly shift the button left in the primary session while running.
      const continuable = !!(subagent && subagent.address && subagent.address.mode === 'continuable')
      const draft = input && typeof input.draft === 'string' ? input.draft : ''
      const phase = input ? input.phase : 'plain'
      const attachments = input && Array.isArray(input.attachmentIds) ? input.attachmentIds.length : 0
      const hasContent = draft.trim() !== '' || attachments > 0
      // Steer needs a running turn AND a steer-capable session (official
      // resolveSubmitMode forces queue otherwise), so disable it when either fails.
      const disabled = !hasContent || phase !== 'plain' || (mode === 'steer' && (!running || !steeringAvailable))
      // Icon mirrors the native primary button's inline SVG (16x16, currentColor).
      // queue = stacked rows (join the queue); steer = bolt (cut into the turn).
      const icon = mode === 'steer'
        ? h('svg', { viewBox: '0 0 16 16', width: '16', height: '16', 'aria-hidden': true },
          h('path', { d: 'M9 1 3 9h4l-1 6 7-9H9l1-5z', fill: 'currentColor' }))
        : h('svg', { viewBox: '0 0 16 16', width: '16', height: '16', 'aria-hidden': true },
          h('path', { d: 'M2 3h12v2H2zm0 4h12v2H2zm0 4h8v2H2z', fill: 'currentColor' }))
      return h('button', {
        type: 'button', 'data-enkeep-send-mode': mode,
        'data-enkeep-send-shift': running && continuable ? '1' : '0',
        title: label, 'aria-label': label,
        disabled,
        onMouseDown: (e) => e.preventDefault(),
        onClick: () => shell.submit(mode, 'click'),
      }, icon)
    }

    /** Slot wrapper: subscribes to the official settings form so the button's
     * mode/label follow busyEnter changes live, then renders the button. */
    function AlternateSendSlot({ shell, convForm, useInput, useSessionStatus, useSession, sessionId }) {
      const [, force] = React.useState(0)
      React.useEffect(() => {
        if (!convForm || typeof convForm.subscribe !== 'function') return undefined
        return convForm.subscribe(() => force((n) => n + 1))
      }, [convForm])
      let busyEnter = 'queue'
      if (convForm && typeof convForm.getSnapshot === 'function') {
        const snap = convForm.getSnapshot() || {}
        const v = snap.value || snap
        if (v.busyEnter === 'steer' || v.busyEnter === 'queue') busyEnter = v.busyEnter
      }
      return h(AlternateSendButton, { shell, busyEnter, useInput, useSessionStatus, useSession, sessionId })
    }

    // Composer dock carries no UI of its own: it exists only to hold the single
    // wordStore inserter (draft read/append via the official inputActions). Both
    // the word panel's "insert" and the sidebar prompt tab's "insert" go through
    // it, so it must stay registered even when no prompt UI is visible.
    function ComposerDock({ useInput, inputActions }) {
      const draft = typeof useInput === 'function' ? (useInput((s) => (s === void 0 ? '' : s.draft)) ?? '') : ''
      const draftRef = React.useRef(draft); draftRef.current = draft
      React.useEffect(() => {
        if (typeof inputActions?.setDraft !== 'function') return undefined
        return wordStore.registerInserter((content) => {
          const base = draftRef.current || ''
          const sep = base !== '' && !/\s$/.test(base) ? ' ' : ''
          inputActions.setDraft(base + sep + content)
        })
      }, [inputActions])
      return null
    }

    // Enkeep-private pinned SessionId set (drives activity list pinned zone + lock).
    // Independent of the official registry pin set: we only call official pin/unpin.
    //
    // Storage role (see STATE-PERSISTENCE-PLAN.md): the authoritative list lives
    // in $DSH_HOME/dsh-enkeep-state.json via the Host route below. These two
    // helpers are NOT dead code — they still serve two jobs:
    //   1. first-frame fallback (render the last-known pins before the fetch lands);
    //   2. degraded backend when the Host route is missing (403/404/405).
    // The key is also the one-shot migration source, so do not delete it.
    const ACTIVITY_PINNED_KEY = 'dsh.enkeep.activity.pinned.v1'
    function readPinned() {
      try {
        const raw = localStorage.getItem(ACTIVITY_PINNED_KEY)
        const v = raw ? JSON.parse(raw) : null
        if (Array.isArray(v)) return v.filter((x) => typeof x === 'string')
      } catch (e) { /* ignore */ }
      return []
    }
    function writePinned(ids) {
      try { localStorage.setItem(ACTIVITY_PINNED_KEY, JSON.stringify(ids)) } catch (e) { /* ignore */ }
    }

    // Pinned-state store. The authoritative list now lives in
    // $DSH_HOME/dsh-enkeep-state.json behind /dsh-enkeep-state/pinned, so it
    // survives cache clears and is shared across browsers and profiles.
    // localStorage keeps two jobs: the first-frame fallback (no flash of an
    // empty pin list) and the degraded backend when the Host route is absent.
    const PINNED_ROUTE = '/dsh-enkeep-state/pinned'
    const PINNED_HEADER = { 'x-dsh-enkeep-state': '1' }
    // One-shot upload marker for the pre-migration localStorage list.
    const PINNED_MIGRATED_KEY = 'dsh.enkeep.migrated.pinned'
    // Stable empty array so an absent snapshot never changes identity per render.
    const EMPTY_PINNED = []
    function pinnedMigrated() {
      try { return localStorage.getItem(PINNED_MIGRATED_KEY) === '1' } catch (e) { return false }
    }
    function markPinnedMigrated() {
      try { localStorage.setItem(PINNED_MIGRATED_KEY, '1') } catch (e) { /* ignore */ }
    }
    // 403/404/405 mean the Host route does not exist (older build, or webServer
    // unavailable): a capability gap, so we fall back to localStorage for good.
    // Anything else (network blip, 5xx) is transient — roll the mutation back and
    // keep trying the server next time instead of forking the source of truth.
    function pinnedRouteMissing(error) {
      const status = error && Number(error.status)
      return status === 403 || status === 404 || status === 405
    }
    function createPinnedStore() {
      let state = { pinned: readPinned(), degraded: false, ready: false }
      const listeners = new Set()
      const getSnapshot = () => state
      const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
      const commit = (next) => { state = next; for (const fn of listeners) fn() }

      async function request(init) {
        const withBody = !!(init && init.body)
        const res = await fetch(PINNED_ROUTE, {
          ...init,
          cache: 'no-store',
          headers: withBody ? { ...PINNED_HEADER, 'content-type': 'application/json' } : PINNED_HEADER,
        })
        if (!res.ok) {
          const error = new Error('pinned route http ' + res.status)
          error.status = res.status
          throw error
        }
        const data = await res.json()
        if (!data || data.ok !== true || !Array.isArray(data.pinned)) {
          const error = new Error('pinned route bad payload')
          error.status = res.status
          throw error
        }
        return data.pinned
      }

      let loading = null
      function load() {
        if (loading) return loading
        loading = (async () => {
          try {
            let remote = await request({ method: 'GET' })
            // One-shot seed: only when the server holds nothing, this browser
            // still has the pre-migration list, and we never migrated before.
            const legacy = readPinned()
            if (remote.length === 0 && legacy.length > 0 && !pinnedMigrated()) {
              try {
                remote = await request({ method: 'POST', body: JSON.stringify({ pinned: legacy }) })
                markPinnedMigrated()
              } catch (e) {
                // Server value stands; the migration is retried on a later load.
              }
            }
            commit({ pinned: remote, degraded: false, ready: true })
          } catch (error) {
            const degraded = pinnedRouteMissing(error)
            commit({
              pinned: degraded ? readPinned() : state.pinned,
              degraded,
              ready: true,
            })
          } finally {
            loading = null
          }
        })()
        return loading
      }

      async function set(pinned) {
        if (state.degraded) {
          writePinned(pinned)
          commit({ pinned, degraded: true, ready: true })
          return pinned
        }
        const previous = state.pinned
        commit({ pinned, degraded: false, ready: true })   // optimistic
        try {
          const saved = await request({ method: 'POST', body: JSON.stringify({ pinned }) })
          commit({ pinned: saved, degraded: false, ready: true })
          return saved
        } catch (error) {
          commit({ pinned: previous, degraded: false, ready: true })   // rollback
          if (typeof console !== 'undefined') {
            console.warn('[enkeep] pinned state write failed, rolled back:', error)
          }
          return previous
        }
      }

      let started = false
      const start = () => {
        if (started || typeof fetch !== 'function' || typeof document === 'undefined') return () => {}
        started = true
        load()
        const onVisible = () => { if (!document.hidden) load() }
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          document.removeEventListener('visibilitychange', onVisible)
          started = false
        }
      }

      return { subscribe, getSnapshot, start, load, set }
    }
    // Factory-scope singleton: every ActivityList mount shares one store, so a
    // remount cannot open a rival copy that overwrites the other's state.
    let pinnedStoreSingleton = null
    function getPinnedStore() {
      if (!pinnedStoreSingleton) pinnedStoreSingleton = createPinnedStore()
      return pinnedStoreSingleton
    }

    // Strip markdown / @mentions / slash-command prefixes down to readable plain
    // text for the one-line prompt bar. Conservative on purpose: never parse or
    // execute content, just remove the common wrappers and collapse whitespace.
    function cleanPromptText(raw) {
      let text = String(raw == null ? '' : raw).replace(/\r/g, '')
      text = text.split('\n').map((line) => line.trim()).filter(Boolean).join(' ')
      text = text.replace(/^[>#*+`\-]+\s*/, '')            // leading markdown markers
      text = text.replace(/\*\*|__|`/g, '')                 // inline bold/code marks
      text = text.replace(/@[^\s@#]+/g, '')                 // @mentions / @file refs
      text = text.replace(/^\/[A-Za-z][\w-]*\s*/, '')       // leading /command
      text = text.replace(/\s+/g, ' ').trim()
      return text
    }

    // LastPromptDockBar: a full-width row in the conversation.input.dock LIST
    // slot (same additive slot as the git branch chip and task progress bar),
    // so the official layout stacks us in normal document flow — no absolute
    // positioning, never overlapping other plugins. Width/centering matches the
    // composer card via CSS. A MutationObserver on <body> only READS the official
    // DOM text into this component's own state; it never mutates React nodes.
    function LastPromptDockBar() {
      const [text, setText] = React.useState('')
      const textRef = React.useRef('')
      const rafRef = React.useRef(null)

      React.useEffect(() => {
        if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => {}
        const scan = () => {
          const nodes = document.querySelectorAll('[data-slot="conversation.chat.flow"] [data-chat-flow-kind="user"]')
          const last = nodes.length ? nodes[nodes.length - 1] : null
          let next = ''
          if (last) {
            // Strip the UI chrome ([data-clock] timestamp) from a detached clone;
            // never mutate the original React-owned node.
            const clone = last.cloneNode(true)
            clone.querySelectorAll('[data-clock]').forEach((n) => n.remove())
            next = cleanPromptText(clone.textContent || last.innerText || '')
          }
          if (next !== textRef.current) { textRef.current = next; setText(next) }
        }
        const schedule = () => {
          if (rafRef.current != null) return
          rafRef.current = requestAnimationFrame(() => { rafRef.current = null; scan() })
        }
        const observer = new MutationObserver((records) => {
          // Ignore our own text/style writes (and <head> style injection) so the
          // observer cannot self-trigger an update loop.
          const onlySelf = records.every((rec) => {
            const t = rec.target
            return (t && t.closest && t.closest('[data-enkeep-lastprompt]')) ||
              (t && t.parentNode && t.parentNode.nodeName === 'HEAD')
          })
          if (!onlySelf) schedule()
        })
        observer.observe(document.body, { childList: true, subtree: true })
        scan() // initial paint
        return () => {
          observer.disconnect()
          if (rafRef.current != null) { cancelAnimationFrame(rafRef.current); rafRef.current = null }
        }
      }, [])

      if (!text) return null // blank session: render nothing, leave no gap
      const copy = (e) => {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation()
        const value = textRef.current
        // Capture the button synchronously: React nulls out synthetic event
        // fields (currentTarget) before async callbacks (.then / setTimeout) run.
        const btn = e && e.currentTarget
        let settled = false
        const done = () => {
          if (settled) return
          settled = true
          if (!btn) return
          const old = btn.textContent
          btn.textContent = '已复制'
          if (typeof setTimeout === 'function') setTimeout(() => { btn.textContent = old }, 1200)
        }
        // Legacy fallback (execCommand) covers contexts where the async Clipboard
        // API is blocked or its promise never settles (e.g. headless browsers).
        const fallback = () => {
          if (settled) return
          try {
            const ta = document.createElement('textarea')
            ta.value = value
            ta.setAttribute('readonly', '')
            ta.style.cssText = 'position:fixed;left:-9999px;top:0;'
            document.body.appendChild(ta)
            ta.select()
            const ok = document.execCommand && document.execCommand('copy')
            ta.remove()
            if (ok) done()
          } catch (err) { settled = true /* give up silently */ }
        }
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(value).then(done, fallback)
            if (typeof setTimeout === 'function') setTimeout(fallback, 600)
          } else fallback()
        } catch (err) { fallback() }
      }
      return h('div', { 'data-enkeep-lastprompt': '' },
        h('div', { 'data-enkeep-lastprompt-inner': '' },
          h('span', { 'data-enkeep-lastprompt-label': '' }, '上一条指令'),
          h('div', { 'data-enkeep-lastprompt-text': '' }, text),
          h('button', {
            'data-enkeep-lastprompt-copy': '',
            type: 'button',
            title: '复制上一条指令',
            onClick: copy,
          }, '复制')
        )
      )
    }

    /**
     * RequirementsButton — 输入框右侧的「要求」入口（仿「常用词」）。
     * 点击弹全宽浮层，`当前对话 / 全局` 两个页签；写入不做乐观更新。
     * 当前对话 = 会话投影；全局 = GET/POST 全局路由 + BroadcastChannel 同步。
     */
    let requirementsChannel = null
    function requirementsBroadcast() {
      try {
        if (requirementsChannel === null && typeof BroadcastChannel !== 'undefined') {
          requirementsChannel = new BroadcastChannel('enkeep-requirements')
        }
      } catch (error) { /* not available: cross-tab sync is best-effort */ }
      return requirementsChannel
    }

    function RequirementsButton({ sessionId, useProjection }) {
      const [open, setOpen] = React.useState(false)
      const [tab, setTab] = React.useState('session')
      const projection = typeof useProjection === 'function' ? useProjection('enkeep-requirements') : undefined
      const useProjectionAvailable = typeof useProjection === 'function'
      const [fallbackSessionItems, setFallbackSessionItems] = React.useState([])
      const sessionItems = useProjectionAvailable && Array.isArray(projection?.items)
        ? projection.items
        : fallbackSessionItems
      const sessionFallbackSeq = React.useRef(0)
      const [globalItems, setGlobalItems] = React.useState(null)
      const [globalLoading, setGlobalLoading] = React.useState(false)
      const [globalError, setGlobalError] = React.useState('')
      const [globalUnavailable, setGlobalUnavailable] = React.useState(false)
      const [newText, setNewText] = React.useState('')
      const [editingId, setEditingId] = React.useState(null)
      const [editText, setEditText] = React.useState('')
      const [pending, setPending] = React.useState(false)
      const pendingRef = React.useRef(false)
      const [error, setError] = React.useState('')
      const errorTimer = React.useRef(null)
      const rootRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const requestSeq = React.useRef(0)

      React.useEffect(() => () => {
        if (errorTimer.current != null) {
          clearTimeout(errorTimer.current)
          errorTimer.current = null
        }
      }, [])

      const showError = (message) => {
        setError(message)
        if (errorTimer.current != null) clearTimeout(errorTimer.current)
        errorTimer.current = setTimeout(() => {
          errorTimer.current = null
          setError('')
        }, 3000)
      }

      const loadGlobal = React.useCallback(async () => {
        const seq = requestSeq.current + 1
        requestSeq.current = seq
        setGlobalLoading(true)
        setGlobalError('')
        try {
          const response = await fetch('/dsh-enkeep-requirements/global', {
            headers: { 'x-dsh-enkeep-requirements': '1' },
          })
          let data = null
          try { data = await response.json() } catch (err) { data = null }
          if (seq !== requestSeq.current) return
          if (response.status === 404) {
            setGlobalUnavailable(true)
            setGlobalItems([])
            return
          }
          if (!response.ok || data === null || data.ok !== true) {
            throw new Error(data !== null && typeof data.error === 'string' ? data.error : `HTTP ${response.status}`)
          }
          setGlobalUnavailable(false)
          setGlobalItems(Array.isArray(data.items) ? data.items : [])
        } catch (err) {
          if (seq === requestSeq.current) {
            setGlobalError(String(err && err.message ? err.message : err))
          }
        } finally {
          if (seq === requestSeq.current) setGlobalLoading(false)
        }
      }, [])

      React.useEffect(() => { loadGlobal() }, [loadGlobal])

      // Some surfaces do not hand a projection hook to child slots. The dock in
      // older versions always had it; to stay safe on the right slot, fall back
      // to the REST state route only when the hook is absent (no double polling
      // on installs that do provide it).
      const loadSessionFallback = React.useCallback(async () => {
        if (useProjectionAvailable) return
        const seq = sessionFallbackSeq.current + 1
        sessionFallbackSeq.current = seq
        try {
          const response = await fetch(`/dsh-enkeep-requirements/state?sessionId=${encodeURIComponent(sessionId)}`, {
            headers: { 'x-dsh-enkeep-requirements': '1' },
          })
          let data = null
          try { data = await response.json() } catch (err) { data = null }
          if (seq !== sessionFallbackSeq.current) return
          if (response.ok && data !== null && data.ok === true && Array.isArray(data.items)) {
            setFallbackSessionItems(data.items)
          }
        } catch (err) { /* panel still usable with the current snapshot */ }
      }, [sessionId, useProjectionAvailable])

      React.useEffect(() => { loadSessionFallback() }, [loadSessionFallback])

      React.useEffect(() => {
        if (!open) return undefined
        loadGlobal()
        loadSessionFallback()
        return undefined
      }, [open, loadGlobal, loadSessionFallback])

      // Cross-tab: another tab changed the shared global list → refresh.
      React.useEffect(() => {
        const channel = requirementsBroadcast()
        if (channel === null) return undefined
        const onMessage = () => loadGlobal()
        channel.addEventListener('message', onMessage)
        return () => channel.removeEventListener('message', onMessage)
      }, [loadGlobal])

      // Switching conversations must not keep a stale panel open.
      React.useEffect(() => {
        setOpen(false)
        setEditingId(null)
        setEditText('')
        setNewText('')
        setError('')
      }, [sessionId])

      // Panel positioning: read composer card rect, write ONLY panel's own style.
      React.useEffect(() => {
        if (!open || !panelRef.current) return undefined
        const p = panelRef.current
        const r = rootRef.current
        if (!r) return undefined
        const c = r.closest('[data-composer-card]') || r.closest('[data-composer-seat]') ||
          r.closest('[class*="composer"]') || r.parentElement?.parentElement?.parentElement || r.parentElement
        if (!c) return undefined
        const u = () => {
          const q = c.getBoundingClientRect()
          p.style.left = q.left + 'px'
          p.style.width = q.width + 'px'
          p.style.bottom = (window.innerHeight - q.top + 8) + 'px'
        }
        u()
        window.addEventListener('resize', u)
        return () => window.removeEventListener('resize', u)
      }, [open])

      // Esc / outside click closes. Do not move focus on close: clicking another
      // button outside must keep focus where the user put it.
      React.useEffect(() => {
        if (!open) return undefined
        const onKey = (event) => {
          if (event.key === 'Escape') {
            setOpen(false)
            setEditingId(null)
            setEditText('')
          }
        }
        const onPointer = (event) => {
          if (rootRef.current !== null && event.target instanceof Node && !rootRef.current.contains(event.target)) {
            setOpen(false)
            setEditingId(null)
            setEditText('')
          }
        }
        window.addEventListener('keydown', onKey)
        document.addEventListener('mousedown', onPointer)
        return () => {
          window.removeEventListener('keydown', onKey)
          document.removeEventListener('mousedown', onPointer)
        }
      }, [open])

      React.useEffect(() => {
        if (open && panelRef.current !== null) {
          try { panelRef.current.focus({ preventScroll: true }) } catch (error) { panelRef.current.focus() }
        }
      }, [open])

      const apply = async (scope, payload, done) => {
        // State updates are async: guard with a ref so a double-click cannot
        // fire two writes before the first render disables the buttons.
        if (pendingRef.current) return
        pendingRef.current = true
        setPending(true)
        try {
          const global = scope === 'global'
          const response = await fetch(global ? '/dsh-enkeep-requirements/global/apply' : '/dsh-enkeep-requirements/apply', {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-dsh-enkeep-requirements': '1',
            },
            body: JSON.stringify(global ? payload : { sessionId, ...payload }),
          })
          let data = null
          try { data = await response.json() } catch (err) { data = null }
          if (!response.ok || data === null || data.ok !== true) {
            throw new Error(data !== null && typeof data.error === 'string' ? data.error : `HTTP ${response.status}`)
          }
          if (data.duplicate === true) {
            // 重复不算成功：保留输入/编辑态，方便用户改一条再存。
            showError('该要求已存在')
            return
          }
          if (global) {
            setGlobalItems(Array.isArray(data.items) ? data.items : [])
            try { requirementsBroadcast()?.postMessage({ type: 'changed' }) } catch (err) { /* best-effort */ }
          } else {
            loadSessionFallback()
          }
          if (typeof done === 'function') done()
        } catch (err) {
          showError(String(err && err.message ? err.message : err))
        } finally {
          pendingRef.current = false
          setPending(false)
        }
      }

      const keyHandler = (save, cancel) => (event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.stopPropagation()
          save()
        } else if (event.key === 'Escape') {
          event.stopPropagation()
          cancel()
        }
      }

      const activeItems = tab === 'global' ? (globalItems ?? []) : sessionItems
      const canEdit = tab === 'session' || (!globalUnavailable && !globalLoading)

      const addNew = () => {
        const text = newText.trim()
        if (text === '' || !canEdit) return
        apply(tab, { action: 'add', text }, () => setNewText(''))
      }
      const saveEdit = () => {
        if (editingId === null) return
        const text = editText.trim()
        if (text === '') {
          showError('要求不能为空')
          return
        }
        apply(tab, { action: 'update', id: editingId, text }, () => {
          setEditingId(null)
          setEditText('')
        })
      }
      const cancelEdit = () => {
        setEditingId(null)
        setEditText('')
      }
      const switchTab = (value) => {
        setTab(value)
        setEditingId(null)
        setEditText('')
        setNewText('')
        setError('')
      }

      const rows = activeItems.map((item) => {
        if (editingId === item.id) {
          return h('li', { key: item.id, className: 'ekeep-req-row', 'data-enkeep-requirements-row': '' },
            h('input', {
              className: 'ekeep-req-input',
              'data-enkeep-requirements-input': '',
              'data-enkeep-requirements-editinput': '',
              value: editText,
              maxLength: 200,
              'aria-label': '修改要求',
              onChange: (event) => setEditText(event.target.value),
              onKeyDown: keyHandler(saveEdit, cancelEdit),
            }),
            h('button', {
              className: 'ekeep-req-action',
              'data-enkeep-requirements-action': '',
              type: 'button',
              title: '保存',
              disabled: pending,
              onClick: saveEdit,
            }, '保存'))
        }
        return h('li', { key: item.id, className: 'ekeep-req-row', 'data-enkeep-requirements-row': '' },
          h('div', { className: 'ekeep-req-text', 'data-enkeep-requirements-text': '' }, item.text),
          h('div', { className: 'ekeep-req-actions', 'data-enkeep-requirements-actions': '' },
            h('button', {
              className: 'ekeep-req-action',
              'data-enkeep-requirements-action': '',
              type: 'button',
              title: '编辑这条要求',
              onClick: () => {
                setEditingId(item.id)
                setEditText(item.text)
              },
            }, '编辑'),
            h('button', {
              className: 'ekeep-req-action ekeep-req-del',
              'data-enkeep-requirements-action': '',
              type: 'button',
              title: '删除这条要求',
              disabled: pending || !canEdit,
              onClick: () => apply(tab, { action: 'remove', id: item.id }),
            }, '删除')))
      })

      const total = sessionItems.length + (globalItems === null ? 0 : globalItems.length)
      const globalCount = globalItems === null ? '…' : String(globalItems.length)
      const emptyText = tab === 'global' ? '全局还没有要求' : '当前对话还没有要求'
      const globalNote = globalUnavailable
        ? '宿主未启用全局要求（请升级 dsh-enkeep）'
        : globalError !== ''
          ? `全局读取失败：${globalError}`
          : globalLoading
            ? '读取中…'
            : '全局要求对所有对话生效；工具中仅根会话可改。'
      const note = tab === 'global' ? globalNote : '当前对话的要求只在本次对话生效。'
      const listBody = tab === 'global' && (globalItems === null || globalLoading)
        ? h('div', { className: 'ekeep-req-empty' }, '读取中…')
        : tab === 'global' && globalUnavailable
          ? h('div', { className: 'ekeep-req-empty' }, '全局要求不可用')
          : tab === 'global' && globalError !== ''
            ? h('div', { className: 'ekeep-req-empty' }, '全局读取失败')
            : activeItems.length === 0
              ? h('div', { className: 'ekeep-req-empty' }, emptyText)
              : h('ul', { className: 'ekeep-req-list' }, rows)

      return h('div', { className: 'ekeep-req-root', ref: rootRef },
        h('button', {
          className: 'ekeep-req-trigger',
          'data-enkeep-requirements-trigger': '',
          type: 'button',
          title: `要求（全局 ${globalItems === null ? '…' : globalItems.length} / 当前 ${sessionItems.length}）`,
          'aria-label': `要求清单，全局 ${globalItems === null ? 0 : globalItems.length} 条，当前 ${sessionItems.length} 条`,
          'aria-haspopup': 'dialog',
          'aria-expanded': open ? 'true' : 'false',
          onMouseDown: (event) => event.preventDefault(),
          onClick: () => {
            if (open) {
              setEditingId(null)
              setEditText('')
            }
            setOpen((value) => !value)
          },
        },
          h('span', { className: 'ekeep-req-triggerLabel' }, '要求'),
          h('span', { className: 'ekeep-req-badge' + (total === 0 ? ' ekeep-req-badgeZero' : '') }, String(total))),
        open
          ? h('div', {
            ref: panelRef,
            className: 'ekeep-req-panel',
            'data-enkeep-requirements-panel': '',
            role: 'dialog',
            'aria-label': '要求',
            tabIndex: -1,
            onMouseDown: (event) => event.stopPropagation(),
          },
            h('div', { className: 'ekeep-req-tabs', role: 'tablist', 'aria-label': '要求范围' },
              [['session', `当前对话 ${sessionItems.length}`], ['global', `全局 ${globalCount}`]].map(([value, label]) => h('button', {
                key: value,
                className: 'ekeep-req-tab' + (tab === value ? ' ekeep-req-tabActive' : ''),
                'data-enkeep-requirements-tab': value,
                type: 'button',
                role: 'tab',
                'aria-selected': tab === value ? 'true' : 'false',
                onClick: () => switchTab(value),
              }, label))),
            h('div', { className: 'ekeep-req-note' },
              note,
              tab === 'global' && globalError !== ''
                ? h('button', { className: 'ekeep-req-action', type: 'button', onClick: loadGlobal }, '重试')
                : null),
            listBody,
            h('div', { className: 'ekeep-req-addRow' },
              h('input', {
                className: 'ekeep-req-input',
                'data-enkeep-requirements-input': '',
                'data-enkeep-requirements-addinput': '',
                value: newText,
                maxLength: 200,
                disabled: !canEdit,
                placeholder: tab === 'global' ? '添加一条全局要求，回车保存…' : '添加一条要求，回车保存…',
                'aria-label': tab === 'global' ? '添加全局要求' : '添加要求',
                onChange: (event) => setNewText(event.target.value),
                onKeyDown: keyHandler(addNew, () => setNewText('')),
              }),
              h('button', {
                className: 'ekeep-req-confirm',
                'data-enkeep-requirements-addbtn': '',
                type: 'button',
                disabled: pending || !canEdit || newText.trim() === '',
                onClick: addNew,
              }, '添加')),
            error !== '' ? h('div', { className: 'ekeep-req-error', 'data-enkeep-requirements-error': '' }, error) : null)
          : null)
    }

    /** Tiny inline refresh glyph — HeaderIcon has no refresh kind. */
    function SkillRefreshIcon() {
      return h('svg', {
        width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: false,
      },
        h('path', { d: 'M13.2 8a5.2 5.2 0 1 1-1.7-3.9' }),
        h('path', { d: 'M13.4 2.9v3.6h-3.6' }))
    }

    /**
     * SkillsPanel — body of the 技能 tab (read-only list).
     * Bucketing runs in ActivityList because the tab label shows the same
     * numbers; fetching and insertion are owned by ActivityList too, which holds
     * the session id and every invalidation source.
     */
    /**
     * Bounds of the layout's centre column. The official settings page owns
     * exactly this box (it replaces the chat column instead of floating a
     * dialog), so the skill viewer reuses it to feel native: the sidebar stays
     * clickable while the detail surface covers the whole right side.
     */
    const measureCenterColumn = () => {
      if (typeof document === 'undefined' || typeof window === 'undefined') return null
      const column = document.querySelector('[class*="_centerCol"]')
      const rect = column ? column.getBoundingClientRect() : null
      if (rect && rect.width > 0 && rect.height > 0) {
        return {
          left: Math.round(rect.left), top: Math.round(rect.top),
          width: Math.round(rect.width), height: Math.round(rect.height),
        }
      }
      return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
    }

    /**
     * Bounds of the centre column (chat area). The official settings page takes
     * this exact box, so a full-area reading/editing surface reuses it.
     * Subscribes to both window resize and the column's own box change: the
     * sidebar collapsing resizes the column without firing a window resize.
     */
    function useViewerBounds() {
      const [bounds, setBounds] = React.useState(measureCenterColumn)
      React.useEffect(() => {
        const sync = () => setBounds(measureCenterColumn())
        window.addEventListener('resize', sync)
        const column = typeof document !== 'undefined' ? document.querySelector('[class*="_centerCol"]') : null
        const observer = column && typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null
        if (observer && column) observer.observe(column)
        return () => {
          window.removeEventListener('resize', sync)
          if (observer) observer.disconnect()
        }
      }, [])
      return bounds
    }

    function SkillViewer({ skill, state, onClose }) {
      const bounds = useViewerBounds()
      const style = bounds
        ? {
          left: bounds.left + 'px', top: bounds.top + 'px',
          width: bounds.width + 'px', height: bounds.height + 'px',
        }
        : { left: 0, top: 0, width: '100vw', height: '100vh' }
      let body
      if (state.status === 'loading') {
        body = h('p', { 'data-enkeep-skill-view-note': true, style: { margin: 0 } }, '正在读取…')
      } else if (state.status === 'failed') {
        body = h('p', { 'data-enkeep-modal-error': true, style: { margin: 0 } }, '读取失败：' + state.error)
      } else {
        body = h('div', null,
          h(MarkdownBoundary, {
            component: MarkdownText,
            fallback: h('pre', { 'data-enkeep-skill-view-raw': true }, state.body),
          }, MarkdownText ? h(MarkdownText, { text: state.body, labels: MARKDOWN_LABELS }) : null),
          state.truncated ? h('p', { 'data-enkeep-skill-view-note': true }, '内容过长，仅显示前 512 KB。') : null)
      }
      return h('div', {
        'data-enkeep-viewer': true,
        style,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': '技能详情：' + skill.name,
      },
      h('div', { 'data-enkeep-viewer-head': true },
        h('strong', { 'data-enkeep-viewer-title': true }, '/' + skill.name),
        h('span', { 'data-enkeep-viewer-path': true, title: skill.path }, skill.path || '（无文件路径）'),
        h('button', {
          type: 'button',
          'data-enkeep-viewer-close': true,
          title: '关闭',
          'aria-label': '关闭',
          onClick: onClose,
        }, '×')),
      h('div', { 'data-enkeep-viewer-body': true },
        h('div', { 'data-enkeep-viewer-inner': true }, body)))
    }

    /** Icons for the skill row actions, falling back to glyphs if primitives miss. */
    function SkillActionIcon({ kind }) {
      if (kind === 'copy') return IconCopyPath ? h(IconCopyPath, { size: 14 }) : h('span', { 'data-enkeep-icon-text': true }, '⧉')
      if (kind === 'view') return IconInspectPath ? h(IconInspectPath, { size: 14 }) : h('span', { 'data-enkeep-icon-text': true }, '≡')
      return IconTrashPath ? h(IconTrashPath, { size: 14 }) : h(HeaderIcon, { kind: 'delete' })
    }

    function SkillsPanel({ hasSession, status, buckets, filter, onFilter, onInsert, onRetry, onCopy, onView, onDelete }) {
      const shown = filter === 'project' ? buckets.project
        : filter === 'global' ? buckets.global
          : buckets.project.concat(buckets.global)
      let body
      if (!hasSession) {
        body = h('div', { 'data-enkeep-skill-note': true }, '选择对话后显示技能')
      } else if (status === 'loading') {
        body = h('div', { 'data-enkeep-skill-note': true }, '正在读取技能…')
      } else if (status === 'failed') {
        body = h('button', {
          type: 'button', 'data-enkeep-skill-retry': true, onClick: onRetry,
        }, '技能列表读取失败，点击重试')
      } else if (shown.length === 0) {
        body = h('div', { 'data-enkeep-skill-note': true },
          filter === 'project' ? '当前对话没有项目技能'
            : filter === 'global' ? '当前对话没有全局技能'
              : '当前对话没有可用技能')
      } else {
        body = h('div', { 'data-enkeep-skill-list': true }, shown.map((skill) => {
          const description = typeof skill.description === 'string' ? skill.description : ''
          const whenToUse = typeof skill.whenToUse === 'string' ? skill.whenToUse : ''
          const title = '/' + skill.name + (description !== '' ? ' — ' + description : '') +
            (whenToUse !== '' ? ' · ' + whenToUse : '')
          // Only skills backed by a file expose row actions: bundled platform
          // skills have no path, so there is nothing to read, copy or delete.
          const skillPath = typeof skill.path === 'string' ? skill.path : ''
          const actions = skillPath === '' ? null : h('div', { 'data-enkeep-activity-row-actions': true },
            h('button', {
              type: 'button',
              'data-enkeep-row-action': true,
              'data-enkeep-skill-action': 'copy',
              title: '复制路径',
              'aria-label': '复制技能 ' + skill.name + ' 的绝对路径',
              onClick: (e) => { e.stopPropagation(); onCopy(skill) },
            }, h(SkillActionIcon, { kind: 'copy' })),
            h('button', {
              type: 'button',
              'data-enkeep-row-action': true,
              'data-enkeep-skill-action': 'view',
              title: '查看技能内容',
              'aria-label': '查看技能 ' + skill.name,
              onClick: (e) => { e.stopPropagation(); onView(skill) },
            }, h(SkillActionIcon, { kind: 'view' })),
            h('button', {
              type: 'button',
              'data-enkeep-row-action': true,
              'data-enkeep-skill-action': 'delete',
              title: '删除技能',
              'aria-label': '删除技能 ' + skill.name,
              onClick: (e) => { e.stopPropagation(); onDelete(skill) },
            }, h(SkillActionIcon, { kind: 'delete' })))
          return h('div', {
            key: skill.name,
            'data-enkeep-skill-item': true,
            'data-enkeep-skill-file': skillPath === '' ? undefined : true,
          },
            h('button', {
              type: 'button', 'data-enkeep-skill-main': true, title,
              onClick: () => onInsert(skill.name),
            },
              h('span', { 'data-enkeep-skill-name': true }, '/' + skill.name),
              description !== '' ? h('span', { 'data-enkeep-skill-desc': true }, description) : null),
            actions)
        }))
      }
      // Without a session there is nothing to load, so report `no-session` even
      // before the fetch effect has had a chance to run.
      const state = hasSession ? status : 'no-session'
      return h('div', { 'data-enkeep-skill-panel': true, 'data-enkeep-skills-state': state },
        h('div', { 'data-enkeep-skill-bar': true, role: 'group', 'aria-label': '技能范围' },
          [['all', '全部'], ['global', '全局'], ['project', '当前项目']].map(([value, label]) => h('button', {
            key: value,
            type: 'button',
            'data-enkeep-skill-filter': value,
            'aria-pressed': filter === value ? 'true' : 'false',
            onClick: () => onFilter(value),
          }, label))),
        body)
    }

    /**
     * De-duplicated, project-first buckets for the 技能 tab.
     * Two passes so a project skill wins over a same-named global one: the
     * catalog is not ordered by specificity, and "first one wins" could hide the
     * project copy behind the global copy (leaving the 当前项目 chip short).
     */
    function buildSkillBuckets(skills, cwd) {
      const seen = new Set()
      const project = []
      const global = []
      const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'en')
      const accept = (skill, bucket) => {
        if (!skill || typeof skill.name !== 'string' || skill.name === '') return
        if (seen.has(skill.name)) return
        seen.add(skill.name)
        bucket.push(skill)
      }
      const list = Array.isArray(skills) ? skills : []
      list.forEach((skill) => { if (classifySkill(skill, cwd) === 'project') accept(skill, project) })
      list.forEach((skill) => { if (classifySkill(skill, cwd) !== 'project') accept(skill, global) })
      project.sort(byName)
      global.sort(byName)
      return { project, global, all: project.length + global.length }
    }

    function ActivityList({ form, collapsed, openSession, newSession, addWorkspace, openSettings, pinSession, unpinSession, archiveSession, renameSession, deleteWorkspace, useSessions, useSessionStatus, useWorkspaces }) {
      // 对话常驻一段；提示词 / 工作区 / 技能三个低频段合并在同一个页签区（默认提示词）。
      // 选中的工作区只影响新建会话目录。
      const [selectedWorkspaceId, setSelectedWorkspaceId] = React.useState(null)
      // 外派子树唯一驱动源：selectedId。选中某个助手对话时，它的外派会话以
      // 树形直接挂在该行下面，不再有独立的底部面板。同步 ref 保证同一帧连点
      // 读到最新值；收起状态只对「当前选中的那一条」生效（换个对话即自动展开）。
      const [selectedId, setSelectedId] = React.useState(null)
      const selectedIdRef = React.useRef(null)
      const [collapsedWorkersFor, setCollapsedWorkersFor] = React.useState(null)
      // 外派高亮与 selectedId（助手对话）解耦：点击外派只改高亮、打开会话，
      // 不动上区选中态也不收起子树，保证在一个助手对话下能连续查看全部外派。
      const [activeWorkerId, setActiveWorkerId] = React.useState(null)
      const [, setTick] = React.useState(0)
      const [hours, setHours] = React.useState(24)
      const [itemLimit, setItemLimit] = React.useState(DEFAULT_ITEM_LIMIT)
      const [dispatchLimit, setDispatchLimit] = React.useState(DEFAULT_DISPATCH_LIMIT)
      const [busy, setBusy] = React.useState(false)
      const busyRef = React.useRef(false)
      // Pinned set + dialogs (row actions). The authoritative list lives on the
      // Host now (dsh-enkeep-state.json); the store seeds from localStorage so
      // the first frame still shows the last-known pins instead of an empty list.
      const pinnedStore = getPinnedStore()
      const pinnedStoreState = useExternalStore(pinnedStore)
      const pinned = pinnedStoreState && Array.isArray(pinnedStoreState.pinned)
        ? pinnedStoreState.pinned
        : EMPTY_PINNED
      // Synchronous mirror of the committed pinned list. React state updates are
      // async, so two pin clicks landing in one render frame would both read the
      // stale `pinned` snapshot and overwrite each other (only one stayed pinned).
      // Every mutation goes through commitPinned, which keeps ref + store in
      // lockstep; reads that must see the latest value use pinnedRef.current.
      const pinnedRef = React.useRef(pinned)
      // Keep the mirror honest when the store changes from outside a click:
      // initial load, cross-tab refresh, or a rolled-back write.
      React.useEffect(() => { pinnedRef.current = pinned }, [pinned])
      React.useEffect(() => pinnedStore.start(), [])
      const [confirmArchive, setConfirmArchive] = React.useState(null) // { id, title }
      const [stopArchiveTarget, setStopArchiveTarget] = React.useState(null) // { id, title } — running session
      const [archiveError, setArchiveError] = React.useState(null) // string
      // Workspace deletion: confirm target + visible failure (never silent).
      const [confirmWorkspaceDelete, setConfirmWorkspaceDelete] = React.useState(null) // { workspaceId, title }
      const [workspaceDeleteError, setWorkspaceDeleteError] = React.useState(null) // string
      const [renameTarget, setRenameTarget] = React.useState(null) // { id, title }
      const [renameDraft, setRenameDraft] = React.useState('')
      const [renameError, setRenameError] = React.useState('')
      const commitPinned = (ids) => {
        pinnedRef.current = ids
        // store.set() commits synchronously (optimistic), so the UI updates in
        // this frame; a failed POST later rolls the list back through the
        // subscription above.
        pinnedStore.set(ids)
      }
      // Archive success must drop the id from our pinned set even across a slow
      // async call — read the ref so a stale `pinned` closure can't resurrect it.
      const unpinLocal = (id) => {
        commitPinned(pinnedRef.current.filter((x) => x !== id))
      }
      // Official marks a running-session archive refusal with a stable error name
      // + rpc code (bundles don't share error-class identity) — detect by field.
      const isSessionActiveError = (err) => {
        if (!err || typeof err !== 'object') return false
        const rpc = err.rpcError || {}
        return rpc.code === 'workspace/session-active'
      }
      const errMessage = (err, fallback) => (err && err.message ? err.message : fallback)

      // Run a header action with a shared busy guard (ref: immune to rapid double-clicks).
      const runAction = (fn) => async () => {
        if (busyRef.current || typeof fn !== 'function') return
        busyRef.current = true
        setBusy(true)
        try { await fn() } catch (error) { console.warn('[enkeep] activity action failed', error) } finally { busyRef.current = false; setBusy(false) }
      }

      // Re-render when the config form changes (window hours / item limit).
      const readLimits = () => {
        const val = (form.getSnapshot().value || {})
        const h = Number(val.activityWindowHours)
        setHours(Number.isFinite(h) && h >= 1 ? h : 24)
        const n = Number(val.activityItemLimit)
        setItemLimit(Number.isFinite(n) && n >= 1 && n <= 200 ? Math.trunc(n) : DEFAULT_ITEM_LIMIT)
        const d = Number(val.dispatchItemLimit)
        setDispatchLimit(Number.isFinite(d) && d >= 1 && d <= 200 ? Math.trunc(d) : DEFAULT_DISPATCH_LIMIT)
      }
      React.useEffect(() => form.subscribe(readLimits), [form])
      React.useEffect(() => { readLimits() }, [form])

      // Time-window sessions must fall out on their own: re-evaluate each minute
      // and whenever the window regains focus. Dispose both on unmount (HMR safe).
      React.useEffect(() => {
        const timer = setInterval(() => setTick((n) => n + 1), 60000)
        const onFocus = () => setTick((n) => n + 1)
        window.addEventListener('focus', onFocus)
        return () => { clearInterval(timer); window.removeEventListener('focus', onFocus) }
      }, [])

      // --- Row actions: pin / archive / rename ---
      // Debounce entry points: official calls are fire-and-forget (busyRef is
      // released synchronously), so a timestamp guard stops rapid re-clicks from
      // issuing duplicate pin/archive/rename calls. Dialog confirm buttons use
      // busyRef only (they are one-shot and unmount on action).
      const lastRowActionRef = React.useRef({ key: '', at: 0 })
      const rowActionGuard = (key) => {
        const t = Date.now()
        const last = lastRowActionRef.current
        if (busyRef.current) return false
        if (last.key === key && t - last.at < 300) return false
        lastRowActionRef.current = { key, at: t }
        return true
      }
      // Pin is a paired action: always call the official service AND update our
      // private pinned set. Failures on the official side are non-fatal (warn).
      // Use the synchronous ref as the source of truth so rapid clicks on two
      // different rows in one render frame both accumulate instead of the second
      // clobbering the first with a stale snapshot.
      const togglePin = (id) => {
        if (!rowActionGuard('pin:' + id)) return
        const prev = pinnedRef.current
        const isPinned = prev.indexOf(id) !== -1
        const next = isPinned ? prev.filter((x) => x !== id) : [id].concat(prev.filter((x) => x !== id))
        busyRef.current = true
        setBusy(true)
        try {
          const official = isPinned ? unpinSession : pinSession
          if (typeof official === 'function') {
            try { Promise.resolve(official(id)).catch((err) => console.warn('[enkeep] official pin/unpin failed', err)) }
            catch (err) { console.warn('[enkeep] official pin/unpin failed', err) }
          }
          commitPinned(next)
        } finally { busyRef.current = false; setBusy(false) }
      }
      const askArchive = (id, title) => {
        if (!rowActionGuard('archive:' + id)) return
        setArchiveError(null)
        setConfirmArchive({ id, title })
      }
      // Archive: try normal archive first. A running session is refused by the
      // Host with workspace/session-active — surface a second, explicit confirm
      // that stops work and archives (stopActivity:true), matching official UX.
      // On success drop the id from our pinned set (functional update, no stale
      // closure). Any other failure shows a visible error instead of silence.
      const confirmArchiveAction = async () => {
        const target = confirmArchive
        setConfirmArchive(null)
        if (!target || typeof archiveSession !== 'function' || busyRef.current) return
        busyRef.current = true
        setBusy(true)
        try {
          await archiveSession(target.id)
          unpinLocal(target.id)
        } catch (err) {
          console.warn('[enkeep] archive failed', err)
          if (isSessionActiveError(err)) setStopArchiveTarget(target)
          else setArchiveError('归档失败：' + errMessage(err, '请稍后重试'))
        } finally { busyRef.current = false; setBusy(false) }
      }
      const confirmStopArchiveAction = async () => {
        const target = stopArchiveTarget
        setStopArchiveTarget(null)
        if (!target || typeof archiveSession !== 'function' || busyRef.current) return
        busyRef.current = true
        setBusy(true)
        try {
          await archiveSession(target.id, { stopActivity: true })
          unpinLocal(target.id)
        } catch (err) {
          console.warn('[enkeep] stop-and-archive failed', err)
          setArchiveError('停止并归档失败：' + errMessage(err, '请稍后重试'))
        } finally { busyRef.current = false; setBusy(false) }
      }
      // Delete a workspace registration (dsh's own workspaces.delete; folder + logs kept).
      const askDeleteWorkspace = (workspaceId, title) => {
        setWorkspaceDeleteError(null)
        setConfirmWorkspaceDelete({ workspaceId, title })
      }
      const confirmDeleteWorkspace = async () => {
        const target = confirmWorkspaceDelete
        setConfirmWorkspaceDelete(null)
        if (!target || busyRef.current) return
        if (typeof deleteWorkspace !== 'function') {
          setWorkspaceDeleteError('删除服务不可用')
          return
        }
        busyRef.current = true
        setBusy(true)
        try {
          await deleteWorkspace(target.workspaceId)
          // 删除的若是当前选中工作区，清掉选中态，否则顶部两个新建入口会拿失效 id。
          setSelectedWorkspaceId((cur) => cur === target.workspaceId ? null : cur)
        } catch (err) {
          console.warn('[enkeep] workspace delete failed', err)
          setWorkspaceDeleteError('删除工作区失败：' + errMessage(err, '请稍后重试'))
        } finally { busyRef.current = false; setBusy(false) }
      }
      const askRename = (id, title) => {
        if (!rowActionGuard('rename:' + id)) return
        setRenameError('')
        setRenameTarget({ id, title })
        setRenameDraft(title || '')
      }
      const confirmRenameAction = async () => {
        const target = renameTarget
        const next = renameDraft.trim()
        if (!target || !next || next === (target.title || '')) { setRenameTarget(null); setRenameError(''); return }
        if (typeof renameSession !== 'function' || busyRef.current) return
        setRenameError('')
        busyRef.current = true
        setBusy(true)
        try {
          await renameSession(target.id, next)
          setRenameTarget(null)
        } catch (err) {
          console.warn('[enkeep] rename failed', err)
          // Keep the dialog open so the user sees the error and can retry.
          setRenameError('重命名失败：' + errMessage(err, '请稍后重试'))
        } finally { busyRef.current = false; setBusy(false) }
      }

      // 活跃派生会话映射（只读 ?all=1）：挂载即启动单例轮询，订阅快照传给 selectActivity。
      React.useEffect(() => derivedActivityStore.start(), [])
      const derivedState = useExternalStore(derivedActivityStore)
      const activeDerived = derivedState && derivedState.sessions ? derivedState.sessions : null

      const sessions = useSessions ? useSessions((s) => s) : undefined
      const statuses = useSessionStatus ? useSessionStatus((s) => s) : undefined
      const ws = useWorkspaces ? useWorkspaces((s) => s) : undefined
      const archived = ws && ws.archivedSessionIds ? new Set(ws.archivedSessionIds) : new Set()
      // 传有序数组而非 Set：置顶区排序需要「最近置顶在最上」的顺序信息。
      const groups = selectActivity(sessions, statuses, archived, hours, Date.now(), pinned, itemLimit, activeDerived)
      const items = groups.conversations

      // 技能段：数据来自官方会话级 RPC（与输入框 `/` 选择器同一份集合）。
      // 只跟随「当前会话」变化；缓存与事件失效由模块级 skillCatalog 管理。
      const skillSessionId = groups.current
      const skillCwd = typeof useSessions === 'function'
        ? useSessions((s) => (skillSessionId ? s.byId[skillSessionId]?.cwd : void 0))
        : void 0
      const [skillFilter, setSkillFilter] = React.useState('all')
      const [skillReload, setSkillReload] = React.useState(0)
      // `sessionId` is stored with the rows so a session switch can tell "these
      // rows belong to the old conversation" from "these rows are this one's".
      const [skillState, setSkillState] = React.useState({ sessionId: null, status: 'loading', skills: [] })
      React.useEffect(() => {
        if (!skillSessionId) {
          setSkillState({ sessionId: null, status: 'no-session', skills: [] })
          return undefined
        }
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null
        let alive = true
        // Keep already-rendered rows only when they belong to this very session;
        // carrying the previous conversation's rows over would classify them
        // against the new cwd for a frame.
        setSkillState((prev) => (
          prev.sessionId === skillSessionId && prev.skills.length > 0
            ? prev
            : { sessionId: skillSessionId, status: 'loading', skills: [] }
        ))
        skillCatalog.fetch(skillSessionId, ctrl ? ctrl.signal : undefined).then((result) => {
          if (!alive) return
          setSkillState({
            sessionId: skillSessionId,
            status: result.failed ? 'failed' : 'ready',
            skills: result.skills,
          })
        })
        return () => { alive = false; if (ctrl) ctrl.abort() }
      }, [skillSessionId, skillReload])
      React.useEffect(() => skillCatalog.subscribe(() => setSkillReload((n) => n + 1)), [])
      // Shared with the composer panel: clears this session's cache, then lets
      // every subscriber (this component included) refetch.
      const refreshSkills = () => refreshSkillsCatalog(skillSessionId)
      // 技能行动作：查看（markdown）/删除（二次确认）/复制路径（临时提示）。
      // 三种状态都放在 ActivityList 里，因为弹窗要 portal 到 body。
      const [skillView, setSkillView] = React.useState(null)
      const [skillViewState, setSkillViewState] = React.useState({ status: 'idle', body: '', truncated: false, error: '' })
      const [skillDelete, setSkillDelete] = React.useState(null)
      const [skillDeleteBusy, setSkillDeleteBusy] = React.useState(false)
      const [skillDeleteError, setSkillDeleteError] = React.useState('')
      const [copyHint, setCopyHint] = React.useState(null)
      React.useEffect(() => {
        if (!skillView) {
          setSkillViewState({ status: 'idle', body: '', truncated: false, error: '' })
          return undefined
        }
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null
        let alive = true
        setSkillViewState({ status: 'loading', body: '', truncated: false, error: '' })
        fetchSkillBody(skillCwd, skillView.path, ctrl ? ctrl.signal : undefined)
          .then((result) => {
            if (!alive) return
            setSkillViewState({ status: 'ready', body: result.body, truncated: result.truncated, error: '' })
          })
          .catch((error) => {
            if (!alive || (error && error.name === 'AbortError')) return
            setSkillViewState({ status: 'failed', body: '', truncated: false, error: String(error && error.message || error) })
          })
        return () => { alive = false; if (ctrl) ctrl.abort() }
      }, [skillView, skillCwd])
      React.useEffect(() => {
        if (!copyHint) return undefined
        const timer = setTimeout(() => setCopyHint(null), 1600)
        return () => clearTimeout(timer)
      }, [copyHint])
      React.useEffect(() => {
        if (!skillView && !skillDelete) return undefined
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          if (skillDelete) { if (!skillDeleteBusy) setSkillDelete(null); return }
          if (skillView) setSkillView(null)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [skillView, skillDelete, skillDeleteBusy])
      const onCopySkillPath = (skill) => {
        const target = skill && typeof skill.path === 'string' ? skill.path : ''
        copyTextToClipboard(target).then((ok) => setCopyHint({ name: skill ? skill.name : '', ok }))
      }
      const closeSkillView = () => setSkillView(null)
      const openSkillDelete = (skill) => {
        setSkillDelete(skill)
        setSkillDeleteError('')
      }
      const confirmSkillDelete = () => {
        if (!skillDelete || skillDeleteBusy) return
        const skillPath = typeof skillDelete.path === 'string' ? skillDelete.path : ''
        setSkillDeleteBusy(true)
        setSkillDeleteError('')
        deleteSkillFile(skillCwd, skillPath).then(() => {
          setSkillDeleteBusy(false)
          // 删除后同一条技能不能再被查看，先关查看弹窗再刷新列表。
          setSkillView((prev) => (prev && prev.path === skillPath ? null : prev))
          setSkillDelete(null)
          refreshSkills()
        }).catch((error) => {
          setSkillDeleteBusy(false)
          setSkillDeleteError(String(error && error.message || error))
        })
      }
      // 提示词 / 工作区 / 技能页签：默认提示词（工作区与技能是低频段，不占常驻高度）。
      const [bottomTab, setBottomTab] = React.useState('prompt')
      const skillBuckets = React.useMemo(() => buildSkillBuckets(skillState.skills, skillCwd), [skillState.skills, skillCwd])
      // 提示词页签：数据来自 wordStore（与输入框右侧词面板共用同一份存储与
      // 「全部 / 全局 / 当前项目」筛选档），按使用频率降序；新增 / 修改 / 删除
      // 都在侧栏完成。频率为 0 的按 id 稳定排序，避免每次渲染跳动。
      const wordState = useExternalStore(wordStore)
      const promptProjectKey = wordsNormalizeProject(skillCwd)
      const promptBuckets = React.useMemo(() => {
        const byCount = (a, b) => (b.useCount - a.useCount) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
        const global = (wordState.global || []).slice().sort(byCount)
        const project = promptProjectKey === null ? [] : (wordState.projects[promptProjectKey] || []).slice().sort(byCount)
        return { global, project, all: global.concat(project).sort(byCount) }
      }, [wordState, promptProjectKey])
      // wordStore 的筛选档是 all/global/current；无会话时「当前」不可用，只在
      // 视图层回落「全部」，绝不改存储（否则会连带改掉输入框词面板的筛选）。
      const promptFilter = wordState.mode === 'global'
        ? 'global'
        : (wordState.mode === 'current' && promptProjectKey !== null ? 'project' : 'all')
      // 「当前项目」这一档在没有会话时不可选：直接忽略点击，避免出现「按钮看着没
      // 反应、筛选却已被写进存储」的错觉。
      const selectPromptFilter = (value) => {
        if (value === 'project' && promptProjectKey === null) return
        wordStore.setMode(value === 'project' ? 'current' : value)
      }
      const [promptEditor, setPromptEditor] = React.useState(null)
      const [promptDelete, setPromptDelete] = React.useState(null)
      const openPromptEditor = (prompt, bucket) => setPromptEditor(prompt
        ? {
          id: prompt.id,
          bucket,
          keyword: prompt.keyword || '',
          content: prompt.content,
          error: '',
          canProject: promptProjectKey !== null,
        }
        : {
          id: null,
          bucket: promptFilter === 'project' ? 'project' : 'global',
          keyword: '',
          content: '',
          error: '',
          canProject: promptProjectKey !== null,
        })
      const patchPromptEditor = (patch) => setPromptEditor((prev) => (prev ? { ...prev, ...patch } : prev))
      const savePrompt = () => {
        if (!promptEditor) return
        const content = String(promptEditor.content || '')
        if (content.trim() === '') { patchPromptEditor({ error: '正文不能为空' }); return }
        const bucket = promptEditor.bucket === 'project' ? 'project' : 'global'
        if (bucket === 'project' && promptProjectKey === null) {
          patchPromptEditor({ error: '没有打开会话，无法保存到当前项目' })
          return
        }
        const existing = promptEditor.id
          ? [...promptBuckets.global, ...promptBuckets.project].find((p) => p.id === promptEditor.id)
          : null
        const saved = wordStore.upsert({
          id: promptEditor.id || undefined,
          keyword: String(promptEditor.keyword || '').trim(),
          content,
          useCount: existing ? existing.useCount : 0,
        }, bucket, promptProjectKey)
        if (!saved) { patchPromptEditor({ error: '这条提示词没能保存，请检查正文内容' }); return }
        setPromptEditor(null)
      }
      const confirmPromptDelete = () => {
        if (!promptDelete) return
        wordStore.remove(promptDelete.prompt.id, promptDelete.bucket, promptProjectKey)
        setPromptDelete(null)
      }
      // 编辑面是盖住右侧聊天区的整块阅读面（没有遮罩），Esc 关闭。
      React.useEffect(() => {
        if (!promptEditor) return undefined
        const onKey = (e) => { if (e.key === 'Escape') setPromptEditor(null) }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [promptEditor])

      // 工作区 tab：排除派任务目录（固定前缀与 dsh-assistant 约定一致）。
      // 工作区项字段：workspaceId / path / title / sessionIds / createdAt（无 label）。
      const TASK_DIR_PREFIX = 'da-task-'
      const baseName = (p) => String(p || '').split(/[\\/]/).pop() || ''
      // 工作区段始终可见：即使全部是任务目录（过滤后为空），两个新建入口与新增工作区入口仍保留。
      const workspaceItemsRaw = (ws && Array.isArray(ws.items) ? ws.items : []).filter((w) => !baseName(w && w.path).startsWith(TASK_DIR_PREFIX))
      // 排序：按工作区内「最近一条会话的最后活动时间」倒序（宿主注册表顺序是新建在前，
      // 老工作区会沉到底，不符合使用习惯）。没有可用会话时间时退回工作区 createdAt，
      // 最后用注册表原序兜底，保证同一秒内也能稳定排序。
      const sessionById = sessions && sessions.byId ? sessions.byId : undefined
      const workspaceActivityAt = (w) => {
        let newest = 0
        const ids = Array.isArray(w && w.sessionIds) ? w.sessionIds : []
        for (const id of ids) {
          const row = sessionById ? sessionById[id] : undefined
          const at = row && row.updatedAt ? row.updatedAt : 0
          if (at > newest) newest = at
        }
        if (newest > 0) return newest
        const created = Date.parse(String(w && w.createdAt || ''))
        return Number.isFinite(created) ? created : 0
      }
      const workspaceItems = workspaceItemsRaw
        .map((w, index) => ({ w, index, at: workspaceActivityAt(w) }))
        .sort((a, b) => (b.at - a.at) || (a.index - b.index))
        .map((entry) => entry.w)
      // 「当前工作区」与对话行的「当前对话」同义：优先用当前会话所属工作区自动推导，
      // 用户手动点选某个工作区时以点选为准（它同时是「新建会话」的落点）。
      // 没有打开任何会话时退回「最近活跃的对话所属工作区」，保证标记始终有意义。
      // 只认列表里可见的工作区——外派会话属于 da-task-* 隐藏目录，推导结果不在列表里就不标。
      const workspaceIdOfSession = (sid) => {
        if (!sid) return null
        const hit = workspaceItems.find((w) => w && Array.isArray(w.sessionIds) && w.sessionIds.indexOf(sid) >= 0)
        return hit ? hit.workspaceId : null
      }
      // 第二级 must be the row the sidebar has selected, not `items[0]`: when the
      // main view is a dispatched worker the row stays on its parent assistant
      // conversation (`onOpenWorker` never writes `selectedIdRef`), so this level
      // answers correctly. `items[0]` is only the last resort — it is ordered by
      // pinned rank then static id order, *not* by activity.
      const sessionWorkspaceId = workspaceIdOfSession(groups.current)
        || workspaceIdOfSession(selectedIdRef.current)
        || (items.length ? workspaceIdOfSession(items[0].id) : null)
      const currentWorkspaceId = selectedWorkspaceId || sessionWorkspaceId
      // 工作区列表始终渲染（与对话列表上下并列）；即使过滤后为空也保留空态。
      const workspaceListNode = workspaceItems.length
        ? workspaceItems.map((w) => {
          const title = String(w && w.title || baseName(w && w.path))
          return h('div', {
            key: w.workspaceId,
            'data-enkeep-activity-workspace-row': true,
            // 当前工作区标记挂在行容器上：背景由行容器绘制，和对话行（[data-enkeep-activity-item]）一致，
            // 若挂在内部按钮上，hover 时按钮会让出 20px 给动作键，背景就短一截。
            'data-enkeep-current': currentWorkspaceId === w.workspaceId ? true : undefined,
          },
            h('button', {
              type: 'button',
              'data-enkeep-activity-workspace': true,
              title: String(w && w.path || ''),
              onClick: () => setSelectedWorkspaceId(w.workspaceId),
            },
              // 工作区行没有状态点，标题直接顶到 8px 内边距，不补空白占位。
              h('span', { 'data-enkeep-workspace-label': true }, title)),
            h('div', { 'data-enkeep-activity-row-actions': true },
              h('button', {
                type: 'button',
                'data-enkeep-row-action': true,
                title: '删除工作区',
                'aria-label': '删除工作区',
                onClick: (e) => { e.stopPropagation(); askDeleteWorkspace(w.workspaceId, title) },
              }, h(HeaderIcon, { kind: 'delete' }))))
        })
        : h('div', { 'data-enkeep-activity-empty': true }, '暂无工作区')

      // 点击行：同一事件内先同步更新 selectedId，再异步打开会话。
      // openSession 的完成不写回任何子树状态（selectedId 是子树唯一驱动源）。
      // 助手行不画箭头键：再次点击同一行即收起/展开它的外派子树。
      const onSelectRow = (id, options) => {
        const assistant = !!(options && options.assistant)
        const alreadySelected = id === (selectedId || groups.current)
        selectedIdRef.current = id
        setSelectedId(id)
        // 打开某个对话后，「当前工作区」交给会话归属推导，手动点选的工作区不再占位。
        setSelectedWorkspaceId(null)
        setActiveWorkerId(null) // 换助手对话：旧外派高亮失效，等子树重取后按 current 重定
        if (assistant && alreadySelected) {
          setCollapsedWorkersFor((prev) => (prev === id ? null : id))
        } else {
          setCollapsedWorkersFor(null)
        }
        // Skip the redundant re-open only when this conversation is already the
        // main view; keeping the call otherwise is what lets a click on the
        // parent row navigate back from a dispatched worker.
        if (groups.current !== id) openSession(id)
      }

      // 点击子树外派行：只记高亮 + 打开会话；selectedId 保持不变、子树不收起。
      // openSession 会把主界面 current 切到 worker，下面的校正逻辑识别 worker 后不再
      // 改写 selectedId，从而保住上区助手对话与整棵子树。
      const onOpenWorker = (id) => {
        setActiveWorkerId(id)
        openSession(id)
      }

      // derived current 校正：只在 current 本身变化时介入。初始化（selectedId 为空）
      // 以 current 为准；外部切换/retainedBy 变化走与点击相同的 重设→重取 路径。
      // 例外：current 是外派 worker 会话时（点外派或从侧栏切到 worker），上区助手
      // 对话与整棵子树都保持不动，只把高亮同步到该 worker。
      const prevCurrentRef = React.useRef(undefined)
      React.useEffect(() => {
        const prev = prevCurrentRef.current
        prevCurrentRef.current = groups.current
        if (!groups.current) return
        const currentRow = sessions && sessions.byId ? sessions.byId[groups.current] : undefined
        if (isAssistantWorkerSession(groups.current, currentRow)) {
          setActiveWorkerId(groups.current)
          return
        }
        // mainView 回到非 worker（如从官方侧栏点回同一助手、或 worker 被关闭/归档）时
        // 一律清外派高亮；否则下面两个早退分支会让绿高亮残留、与主界面不符。
        setActiveWorkerId(null)
        const adoptingInitial = !selectedIdRef.current
        const correctedExternally = prev !== undefined && prev !== groups.current && selectedIdRef.current !== groups.current
        if (!adoptingInitial && !correctedExternally) return
        selectedIdRef.current = groups.current
        setSelectedId(groups.current)
      }, [groups.current])

      // 左栏始终渲染：空会话/空工作区时保留头部动作与空态，不再整条隐藏。

      return h('div', { 'data-enkeep-activity-list': true },
        // 两个新建入口的大按钮行（回退 + 点击转发目标）：默认被顶栏 22×22 的
        // +A / +S 小按钮取代（html[data-enkeep-header-new] 时 display:none），
        // 只有小按钮注入失败时才显示；小按钮点击转发到这里，复用下面的
        // runAction / busy / selectedWorkspaceId / newSession。
        h('div', { 'data-enkeep-new-row': true },
          h('button', {
            type: 'button',
            'data-enkeep-new': 'assistant',
            disabled: busy,
            title: '新建助手模式对话',
            'aria-label': '新建助手模式对话',
            onClick: runAction(() => newSession('dsh-assistant-main', selectedWorkspaceId)),
          }, h(NewSessionIcon, null), h('span', { 'data-enkeep-new-label': true }, '助手对话')),
          h('button', {
            type: 'button',
            'data-enkeep-new': 'standard',
            disabled: busy,
            title: '新建标准模式对话',
            'aria-label': '新建标准模式对话',
            onClick: runAction(() => newSession('standard', selectedWorkspaceId)),
          }, h(NewSessionIcon, null), h('span', { 'data-enkeep-new-label': true }, '标准对话'))),
        // 上段：对话区。段头固定，只有会话行在自己内部的滚动体里上下滚。
        h('section', { 'data-enkeep-section': 'conversations' },
          h('div', { 'data-enkeep-section-head': true },
            h('strong', null, '对话'),
            h('span', null, String(items.length)),
            // 设置入口常驻「对话」段头右侧（原挂在工作区页签的动作区里）：
            // 它不属于任何一个页签，放在常驻段头才不必先切页签才能点。
            h('div', { 'data-enkeep-section-actions': true },
              h('button', {
                type: 'button',
                'data-enkeep-activity-action': true,
                'data-enkeep-settings-entry': true,
                disabled: busy,
                title: '设置',
                'aria-label': '设置',
                onClick: runAction(openSettings),
              }, h(HeaderIcon, { kind: 'settings' })))),
          h('div', { 'data-enkeep-conversations-scroll': true },
            items.length
            ? items.map((it) => {
              const isSelectedRow = it.id === (selectedId || groups.current)
              // 只有助手模式会话才有外派子树；不画箭头键，靠再次点击该行收起/展开。
              const isAssistantRow = it.countKind === 'dispatch'
              const treeOpen = isAssistantRow && isSelectedRow && collapsedWorkersFor !== it.id
              return h('div', { key: it.id, 'data-enkeep-activity-group': true },
                h('div', {
                  'data-enkeep-activity-item': true,
                  'data-enkeep-pinned': it.pinned ? true : undefined,
                  // 单一高亮源：优先 selectedId（子树驱动的助手对话），未选时退回 current。
                  // 不用 OR —— 从侧栏切到另一个助手而 openSession 未落地时，OR 会让旧 current
                  // 与新 selectedId 同帧双高亮；单一源始终只亮一行。
                  'data-enkeep-current': isSelectedRow ? true : undefined,
                },
                  h('button', {
                    type: 'button',
                    'data-enkeep-activity-main': true,
                    // tooltip 与高亮同源：点外派后 mainView 是 worker，被驱动的助手标
                    // 「外派来源对话」，真正 mainView 的助手才标「当前对话」。
                    title: it.label + (it.awaiting ? '（等待互动）' : '')
                      + (!isSelectedRow ? ''
                        : (it.current ? '（当前对话）' : '（外派来源对话）')),
                    'aria-expanded': isAssistantRow ? treeOpen : undefined,
                    onClick: () => onSelectRow(it.id, { assistant: isAssistantRow }),
                  },
                    h('span', { 'data-enkeep-dot': it.state }),
                    h('span', { 'data-enkeep-activity-label': true }, it.label),
                    it.countKind === 'dispatch'
                      ? h('span', {
                        'data-enkeep-assistant-badge': true,
                        title: '助手模式',
                      }, 'A')
                      : null,
                    it.activityCount > 0
                      ? h('span', {
                        'data-enkeep-activity-count': true,
                        title: it.countKind === 'dispatch'
                          ? ('外派活跃 ' + it.activityCount)
                          : ('运行中的直接子智能体 ' + it.activityCount),
                      }, '(' + it.activityCount + ')')
                      : null),
                  h('div', { 'data-enkeep-activity-row-actions': true },
                    h('button', {
                      type: 'button',
                      'data-enkeep-row-action': true,
                      title: '重命名',
                      'aria-label': '重命名',
                      onClick: (e) => { e.stopPropagation(); askRename(it.id, it.rawTitle) },
                    }, h(HeaderIcon, { kind: 'rename' })),
                    h('button', {
                      type: 'button',
                      'data-enkeep-row-action': true,
                      title: '归档',
                      'aria-label': '归档',
                      onClick: (e) => { e.stopPropagation(); askArchive(it.id, it.label) },
                    }, h(HeaderIcon, { kind: 'archive' })),
                    h('button', {
                      type: 'button',
                      'data-enkeep-row-action': true,
                      'data-enkeep-row-pin': it.pinned ? true : undefined,
                      title: it.pinned ? '取消置顶' : '置顶',
                      'aria-label': it.pinned ? '取消置顶' : '置顶',
                      onClick: (e) => { e.stopPropagation(); togglePin(it.id) },
                    }, h(HeaderIcon, { kind: it.pinned ? 'unpin' : 'pin' })))),
                // 外派子树直接挂在这一行下面（不再是底部的独立面板）。
                treeOpen
                  ? h(WorkerSubtree, {
                    parentId: it.id,
                    sessions,
                    statuses,
                    archivedIds: archived,
                    dispatchLimit,
                    activeWorkerId,
                    onOpenWorker,
                  })
                  : null)
            })
              : h('div', { 'data-enkeep-activity-empty': true }, '暂无活动会话'))),
          // 下段：提示词 / 工作区 / 技能合并成一个页签区（默认提示词），段头即
          // 页签条；右侧动作随页签切换（工作区：新建工作区；技能：刷新；
          // 提示词：新增）。设置入口不在这里——它已移到上方常驻的「对话」段头。
          h('section', { 'data-enkeep-section': 'bottom', 'data-enkeep-bottom-active': bottomTab },
            h('div', { 'data-enkeep-section-head': true },
              // 页签是「二选一的分段控件」，不是 ARIA tabs：没有独立的 tabpanel
              // 容器（工作区页直接是一串行），所以用 aria-pressed 表达选中，
              // 不伪造 role=tab + aria-selected。
              h('div', { 'data-enkeep-bottom-tabs': true, role: 'group', 'aria-label': '提示词、工作区与技能' },
                h('button', {
                  type: 'button',
                  'data-enkeep-bottom-tab': 'prompt',
                  'data-enkeep-tab-active': bottomTab === 'prompt' ? true : undefined,
                  'aria-pressed': bottomTab === 'prompt' ? 'true' : 'false',
                  onClick: () => setBottomTab('prompt'),
                }, '提示词', h('span', null, String(promptBuckets.all.length))),
                h('button', {
                  type: 'button',
                  'data-enkeep-bottom-tab': 'workspace',
                  'data-enkeep-tab-active': bottomTab === 'workspace' ? true : undefined,
                  'aria-pressed': bottomTab === 'workspace' ? 'true' : 'false',
                  onClick: () => setBottomTab('workspace'),
                }, '工作区', h('span', null, String(workspaceItems.length))),
                h('button', {
                  type: 'button',
                  'data-enkeep-bottom-tab': 'skills',
                  'data-enkeep-tab-active': bottomTab === 'skills' ? true : undefined,
                  'aria-pressed': bottomTab === 'skills' ? 'true' : 'false',
                  onClick: () => setBottomTab('skills'),
                }, '技能', h('span', null, String(skillBuckets.all)))),
              h('div', { 'data-enkeep-section-actions': true },
                bottomTab === 'workspace'
                  ? h('button', {
                    type: 'button',
                    'data-enkeep-activity-action': true,
                    disabled: busy,
                    title: '新建工作区',
                    'aria-label': '新建工作区',
                    onClick: runAction(addWorkspace),
                  }, h(HeaderIcon, { kind: 'workspace' }))
                  : bottomTab === 'skills'
                    ? h('button', {
                      type: 'button',
                      'data-enkeep-activity-action': true,
                      'data-enkeep-skills-refresh': true,
                      title: '刷新技能列表',
                      'aria-label': '刷新技能列表',
                      onClick: refreshSkills,
                    }, h(SkillRefreshIcon))
                    : h('button', {
                      type: 'button',
                      'data-enkeep-activity-action': true,
                      'data-enkeep-prompt-add': true,
                      title: '新增提示词',
                      'aria-label': '新增提示词',
                      onClick: () => openPromptEditor(null),
                    }, h('span', { 'data-enkeep-prompt-add-glyph': true, 'aria-hidden': 'true' }, '+')))),
            // 页签内容自带滚动体：页签条固定，只有当前页签的内容上下滚。
            h('div', { 'data-enkeep-bottom-scroll': true },
              // 收窄态（rail）下页签条是隐藏的：此时固定显示工作区行的状态点，
              // 否则停在技能页 / 提示词页会把底部整段留空、rail 上一条状态点都看不到。
              collapsed || bottomTab === 'workspace'
              ? workspaceListNode
              // 技能页：与工作区同构的只读列表，点击行把 `/name ` 插进输入框。
              : bottomTab === 'skills'
                ? h(SkillsPanel, {
                  hasSession: typeof skillSessionId === 'string' && skillSessionId !== '',
                  status: skillState.status,
                  buckets: skillBuckets,
                  filter: skillFilter,
                  onFilter: setSkillFilter,
                  onInsert: (name) => wordStore.insertContent(skillContentOf(name)),
                  onRetry: refreshSkills,
                  onCopy: onCopySkillPath,
                  onView: (skill) => setSkillView(skill),
                  onDelete: openSkillDelete,
                })
                // 提示词页：按使用频率降序，点击整行插入正文（并累加计数）。
                : h(PromptsPanel, {
                  hasSession: typeof skillSessionId === 'string' && skillSessionId !== '',
                  buckets: promptBuckets,
                  filter: promptFilter,
                  onFilter: selectPromptFilter,
                  onInsert: (prompt) => wordStore.insert(prompt.id),
                  onEdit: openPromptEditor,
                  onDelete: (prompt, bucket) => setPromptDelete({ prompt, bucket }),
                }))),
        // Dialogs are portaled to document.body so position:fixed and z-index
        // resolve against the viewport, not the scrollable left-column subtree.
        portalToBody(skillView ? h(SkillViewer, {
          skill: skillView,
          state: skillViewState,
          onClose: closeSkillView,
        }) : null),
        portalToBody(skillDelete ? h('div', {
          'data-enkeep-modal-mask': true,
          onClick: skillDeleteBusy ? undefined : () => setSkillDelete(null),
        },
          h('div', { 'data-enkeep-modal': true, onClick: (e) => e.stopPropagation() },
            h('strong', null, '删除技能'),
            h('p', null, '确定删除技能「' + skillDelete.name + '」？'),
            h('code', { 'data-enkeep-modal-path': true }, skillDelete.path),
            h('p', { 'data-enkeep-modal-note': true },
              classifySkill(skillDelete, skillCwd) === 'project'
                ? '该技能属于当前项目，删除后只影响本项目。'
                : '该技能位于用户级目录，删除后所有项目都不再显示它。'),
            h('p', { 'data-enkeep-modal-danger-note': true }, '此操作会删除磁盘文件，且无法撤销。'),
            skillDeleteError ? h('p', { 'data-enkeep-modal-error': true }, '删除失败：' + skillDeleteError) : null,
            h('div', { 'data-enkeep-modal-actions': true },
              h('button', { type: 'button', disabled: skillDeleteBusy, onClick: () => setSkillDelete(null) }, '取消'),
              h('button', {
                type: 'button',
                'data-enkeep-modal-primary': true,
                'data-enkeep-modal-danger': true,
                disabled: skillDeleteBusy,
                onClick: confirmSkillDelete,
              }, skillDeleteBusy ? '删除中…' : '删除技能')))) : null),
        copyHint ? portalToBody(h('div', {
          'data-enkeep-copy-hint': true,
          'data-hint-ok': copyHint.ok ? true : undefined,
        }, copyHint.ok ? '已复制技能路径' : '复制失败')) : null,
        // 提示词编辑：与技能查看同一种「盖住右侧聊天区」的整块面，不是居中弹窗。
        promptEditor ? portalToBody(h(PromptEditor, {
          draft: promptEditor,
          error: promptEditor.error,
          onChange: patchPromptEditor,
          onCancel: () => setPromptEditor(null),
          onSave: savePrompt,
        })) : null,
        // 删除提示词只移除列表条目（不改已插入的内容，也不碰磁盘）。
        portalToBody(promptDelete ? h('div', {
          'data-enkeep-modal-mask': true,
          onClick: () => setPromptDelete(null),
        },
          h('div', { 'data-enkeep-modal': true, onClick: (e) => e.stopPropagation() },
            h('strong', null, '删除提示词'),
            h('p', null, '确定删除「' + promptTitle(promptDelete.prompt) + '」？'),
            h('code', { 'data-enkeep-modal-path': true }, promptDelete.prompt.content),
            h('p', { 'data-enkeep-modal-note': true },
              promptDelete.bucket === 'project'
                ? '该提示词属于当前项目，删除后只影响本项目。'
                : '该提示词位于全局列表，删除后所有项目都不再显示它。'),
            h('p', { 'data-enkeep-modal-danger-note': true }, '只从列表移除，已经插入到输入框里的内容不受影响。'),
            h('div', { 'data-enkeep-modal-actions': true },
              h('button', { type: 'button', onClick: () => setPromptDelete(null) }, '取消'),
              h('button', {
                type: 'button',
                'data-enkeep-modal-primary': true,
                'data-enkeep-modal-danger': true,
                onClick: confirmPromptDelete,
              }, '删除提示词')))) : null),
        portalToBody(confirmArchive ? h('div', { 'data-enkeep-modal-mask': true, onClick: () => setConfirmArchive(null) },
          h('div', { 'data-enkeep-modal': true, onClick: (e) => e.stopPropagation() },
            h('strong', null, '归档会话'),
            h('p', null, '确定归档会话「' + confirmArchive.title + '」？归档后可在工作区取消归档。'),
            h('div', { 'data-enkeep-modal-actions': true },
              h('button', { type: 'button', onClick: () => setConfirmArchive(null) }, '取消'),
              h('button', { type: 'button', 'data-enkeep-modal-primary': true, onClick: confirmArchiveAction }, '确定归档')))) : null),
        // Second confirm for a running session refused with workspace/session-active.
        portalToBody(stopArchiveTarget ? h('div', { 'data-enkeep-modal-mask': true, onClick: () => setStopArchiveTarget(null) },
          h('div', { 'data-enkeep-modal': true, onClick: (e) => e.stopPropagation() },
            h('strong', null, '会话正在运行'),
            h('p', null, '会话「' + stopArchiveTarget.title + '」仍在进行工作。是否停止其工作并归档？（取消则不改动）'),
            h('div', { 'data-enkeep-modal-actions': true },
              h('button', { type: 'button', onClick: () => setStopArchiveTarget(null) }, '取消'),
              h('button', { type: 'button', 'data-enkeep-modal-primary': true, onClick: confirmStopArchiveAction }, '停止并归档')))) : null),
        // Generic visible failure (archive / stop-and-archive) — never silent.
        portalToBody(archiveError ? h('div', { 'data-enkeep-modal-mask': true, onClick: () => setArchiveError(null) },
          h('div', { 'data-enkeep-modal': true, onClick: (e) => e.stopPropagation() },
            h('strong', null, '操作失败'),
            h('p', { 'data-enkeep-modal-error': true }, archiveError),
            h('div', { 'data-enkeep-modal-actions': true },
              h('button', { type: 'button', 'data-enkeep-modal-primary': true, onClick: () => setArchiveError(null) }, '确定')))) : null),
        // Workspace deletion confirm + visible failure — never silent.
        portalToBody(confirmWorkspaceDelete ? h('div', { 'data-enkeep-modal-mask': true, onClick: () => setConfirmWorkspaceDelete(null) },
          h('div', { 'data-enkeep-modal': true, onClick: (e) => e.stopPropagation() },
            h('strong', null, '删除工作区'),
            h('p', null, '确定删除工作区「' + confirmWorkspaceDelete.title + '」？仅从列表移除，文件夹与会话记录会保留。'),
            h('div', { 'data-enkeep-modal-actions': true },
              h('button', { type: 'button', onClick: () => setConfirmWorkspaceDelete(null) }, '取消'),
              h('button', { type: 'button', 'data-enkeep-modal-primary': true, onClick: confirmDeleteWorkspace }, '删除工作区')))) : null),
        portalToBody(workspaceDeleteError ? h('div', { 'data-enkeep-modal-mask': true, onClick: () => setWorkspaceDeleteError(null) },
          h('div', { 'data-enkeep-modal': true, onClick: (e) => e.stopPropagation() },
            h('strong', null, '操作失败'),
            h('p', { 'data-enkeep-modal-error': true }, workspaceDeleteError),
            h('div', { 'data-enkeep-modal-actions': true },
              h('button', { type: 'button', 'data-enkeep-modal-primary': true, onClick: () => setWorkspaceDeleteError(null) }, '确定')))) : null),
        portalToBody(renameTarget ? h('div', { 'data-enkeep-modal-mask': true, onClick: () => setRenameTarget(null) },
          h('div', { 'data-enkeep-modal': true, onClick: (e) => e.stopPropagation() },
            h('strong', null, '重命名会话'),
            h('input', {
              'data-enkeep-rename-input': true,
              value: renameDraft,
              autoFocus: true,
              onChange: (e) => setRenameDraft(e.target.value),
              onKeyDown: (e) => { if (e.key === 'Enter') confirmRenameAction(); else if (e.key === 'Escape') setRenameTarget(null) },
            }),
            renameError ? h('p', { 'data-enkeep-modal-error': true }, renameError) : null,
            h('div', { 'data-enkeep-modal-actions': true },
              h('button', { type: 'button', onClick: () => setRenameTarget(null) }, '取消'),
              h('button', { type: 'button', 'data-enkeep-modal-primary': true, onClick: confirmRenameAction }, '确定')))) : null))
    }

    // --- Common words / structured prompts (ported from dsh-wordbox, upgraded) --
    // localStorage keys — enkeep-owned. They hold v2 Prompt objects now; any
    // legacy string[] left in them is migrated on read by normalizePromptList.
    const WORDS_GLOBAL_KEY = 'dsh.enkeep.words.global.v1'
    const WORDS_PROJECT_KEY = 'dsh.enkeep.words.project.v1'
    const WORDS_MODE_KEY = 'dsh.enkeep.words.mode.v1'
    const WORDS_MODES = ['all', 'global', 'current']
    const WORDS_SYNC_URL = '/dsh-enkeep-words/state'
    const WORDS_SYNC_HEADERS = { 'x-dsh-enkeep-words': '1' }
    const WORDS_SYNC_POLL_MS = 10000
    const WORDS_FLOW_SPEED = 60 // px/s for long-label marquee

    // v2 Prompt = { id, keyword, content, useCount }. v1 string → object, zero loss.
    function normalizePrompt(raw, i) {
      if (typeof raw === 'string') {
        return raw === '' ? null : { id: 'legacy-' + i, keyword: '', content: raw, useCount: 0 }
      }
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
      const content = typeof raw.content === 'string' ? raw.content : ''
      if (content === '') return null
      let id = typeof raw.id === 'string' && raw.id !== '' ? raw.id : ''
      if (id === '') {
        let hash = 0
        for (const ch of content) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) | 0
        id = 'auto-' + i + '-' + (hash >>> 0).toString(36)
      }
      const keyword = typeof raw.keyword === 'string' ? raw.keyword : ''
      const useCount = Number.isFinite(raw.useCount) ? Math.max(0, Math.trunc(raw.useCount)) : 0
      return { id, keyword, content, useCount }
    }
    function normalizePromptList(list) {
      if (!Array.isArray(list)) return []
      const out = []
      const seen = new Set()
      list.forEach((raw, i) => {
        const p = normalizePrompt(raw, i)
        if (p !== null && !seen.has(p.id)) { seen.add(p.id); out.push(p) }
      })
      return out
    }

    function wordsLoadList(key) {
      try { return normalizePromptList(JSON.parse(localStorage.getItem(key))) } catch { return [] }
    }
    function wordsLoadProjects() {
      try {
        const parsed = JSON.parse(localStorage.getItem(WORDS_PROJECT_KEY))
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
        const out = {}
        for (const [dir, list] of Object.entries(parsed)) {
          const items = normalizePromptList(list)
          if (items.length > 0) out[dir] = items
        }
        return out
      } catch { return {} }
    }
    function wordsSaveList(key, list) {
      try { localStorage.setItem(key, JSON.stringify(list)) } catch { /* quota/disabled: ignore */ }
    }
    function wordsSaveProjects(projects) {
      try {
        const out = {}
        for (const [dir, list] of Object.entries(projects)) {
          if (Array.isArray(list) && list.length > 0) out[dir] = list
        }
        localStorage.setItem(WORDS_PROJECT_KEY, JSON.stringify(out))
      } catch { /* ignore */ }
    }
    function wordsLoadMode() {
      try {
        const raw = localStorage.getItem(WORDS_MODE_KEY)
        return WORDS_MODES.includes(raw) ? raw : 'all'
      } catch { return 'all' }
    }
    function wordsSaveMode(mode) {
      try { localStorage.setItem(WORDS_MODE_KEY, mode) } catch { /* ignore */ }
    }
    function wordsNormalizeProject(cwd) {
      if (typeof cwd !== 'string' || cwd === '') return null
      return cwd.replace(/[/\\]+$/, '').replace(/\\/g, '/').toLowerCase()
    }
    // Row label: keyword first; otherwise the content itself with runs of
    // whitespace collapsed. No character budget here — the row clips it with
    // CSS ellipsis, so how much is visible follows the sidebar width instead of
    // a fixed cut. The full text stays available through the row's `title`.
    // 完整口径：有关键词就是「关键词：正文」，否则是压成单行的正文。侧栏页签与
    // 输入框词面板共用这一份，避免同一条提示词在两边显示成两个样子；长度交给
    // CSS 省略号，不在数据层截断。
    function promptText(p) {
      const body = String(p.content || '').replace(/\s+/g, ' ').trim()
      const keyword = typeof p.keyword === 'string' ? p.keyword.trim() : ''
      return keyword === '' ? body : keyword + '：' + body
    }

    // 需要固定宽度的位置（弹窗标题、悬停提示）用短标签，避免整段正文涌进来。
    function promptTitle(p, limit = 28) {
      const text = promptText(p)
      return text.length > limit ? text.slice(0, limit) + '…' : text
    }

    // Three-way merge by id: base=last synced, theirs=server, mine=local.
    // Local edits win; a side's deletion is respected; shared ids take the max
    // useCount so concurrent usage never loses counts.
    function mergePrompts(base, theirs, mine) {
      const baseIds = new Set(base.map((p) => p.id))
      const theirsIds = new Set(theirs.map((p) => p.id))
      const mineIds = new Set(mine.map((p) => p.id))
      const out = []
      const seen = new Set()
      for (const p of mine) {
        if (baseIds.has(p.id) && !theirsIds.has(p.id)) continue // deleted by server
        out.push(p); seen.add(p.id)
      }
      for (const p of theirs) {
        if (!seen.has(p.id)) {
          if (baseIds.has(p.id) && !mineIds.has(p.id)) continue // deleted locally
          out.push(p); seen.add(p.id)
        } else {
          const idx = out.findIndex((x) => x.id === p.id)
          if (p.useCount > out[idx].useCount) out[idx] = { ...out[idx], useCount: p.useCount }
        }
      }
      return out
    }

    /**
     * Module-level single source of truth shared by the composer word panel
     * (input.right), the sidebar 「提示词」 tab and the settings editor. Owning
     * sync here avoids several components each running their own poll/push and
     * clobbering each other.
     */
    function createWordStore() {
      let state = {
        mode: wordsLoadMode(),
        global: wordsLoadList(WORDS_GLOBAL_KEY),
        projects: wordsLoadProjects(),
      }
      let rev = 0
      let hydrated = false
      let sentFp = null
      let baseState = null
      let warned = false
      let started = false
      // Two independent seats hand us a way to write into the composer (our own dock
      // bridge, and the word panel that lives in `conversation.input.right`). A single
      // slot would let whichever registered last own it, so unmounting that one — for
      // example while the word panel is switched off — silently killed every insert.
      const inserters = new Set()
      let pushTimer = null
      let pullTimer = null
      const listeners = new Set()

      const fp = (m, g, p) => JSON.stringify([m, g, p])
      const getSnapshot = () => state

      const persist = () => {
        wordsSaveList(WORDS_GLOBAL_KEY, state.global)
        wordsSaveProjects(state.projects)
        wordsSaveMode(state.mode)
      }
      const notify = () => { for (const fn of listeners) fn() }
      const commit = (next) => {
        state = next
        persist()
        notify()
        schedulePush()
      }
      const schedulePush = () => {
        if (!hydrated) return
        if (pushTimer !== null) clearTimeout(pushTimer)
        pushTimer = setTimeout(push, 800)
      }
      const subscribe = (fn) => {
        listeners.add(fn)
        if (!started) start()
        return () => { listeners.delete(fn) }
      }
      const registerInserter = (fn) => {
        inserters.add(fn)
        return () => { inserters.delete(fn) }
      }
      // Newest wins, and a seat that throws is skipped instead of blocking the others.
      const runInserter = (content) => {
        const pending = Array.from(inserters)
        for (let i = pending.length - 1; i >= 0; i -= 1) {
          try {
            pending[i](content)
            return true
          } catch (error) {
            console.warn('[enkeep] prompt insert failed', error)
          }
        }
        return false
      }
      const locate = (id) => {
        const g = state.global.find((p) => p.id === id)
        if (g) return { list: 'global', key: null, prompt: g }
        for (const [k, list] of Object.entries(state.projects)) {
          const item = list.find((p) => p.id === id)
          if (item) return { list: 'projects', key: k, prompt: item }
        }
        return null
      }
      const genId = () => 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)
      const bump = (list, id) => list.map((p) => (p.id === id ? { ...p, useCount: p.useCount + 1 } : p))

      // Public actions — every one goes through commit() so both subscribers update.
      const insert = (id) => {
        const loc = locate(id)
        if (!loc) return false
        // 没能写进输入框就不算一次使用：否则统计会被「点了但没插进去」的动作污染。
        if (!runInserter(loc.prompt.content)) return false
        if (loc.list === 'global') commit({ ...state, global: bump(state.global, id) })
        else commit({ ...state, projects: { ...state.projects, [loc.key]: bump(state.projects[loc.key], id) } })
        return true
      }
      // Returns the stored prompt, or null when the input cannot be normalised — the
      // caller surfaces that instead of closing the editor on a silent no-op.
      const upsert = (prompt, bucket, key) => {
        const p = normalizePrompt({ ...prompt, id: prompt.id || genId() }, 0)
        if (!p) return null
        if (bucket === 'global') {
          const exists = state.global.some((x) => x.id === p.id)
          commit({ ...state, global: exists ? state.global.map((x) => (x.id === p.id ? p : x)) : [...state.global, p] })
        } else {
          if (!key) return null
          const cur = state.projects[key] ?? []
          const exists = cur.some((x) => x.id === p.id)
          commit({ ...state, projects: { ...state.projects, [key]: exists ? cur.map((x) => (x.id === p.id ? p : x)) : [...cur, p] } })
        }
        return p
      }
      const remove = (id, bucket, key) => {
        if (bucket === 'global') commit({ ...state, global: state.global.filter((p) => p.id !== id) })
        else if (key) commit({ ...state, projects: { ...state.projects, [key]: (state.projects[key] ?? []).filter((p) => p.id !== id) } })
      }
      const resetCount = (id, bucket, key) => {
        const zero = (list) => list.map((p) => (p.id === id ? { ...p, useCount: 0 } : p))
        if (bucket === 'global') commit({ ...state, global: zero(state.global) })
        else if (key) commit({ ...state, projects: { ...state.projects, [key]: zero(state.projects[key] ?? []) } })
      }
      const resetAllCounts = () => {
        const zero = (list) => list.map((p) => ({ ...p, useCount: 0 }))
        const projects = {}
        for (const [k, list] of Object.entries(state.projects)) projects[k] = zero(list)
        commit({ ...state, global: zero(state.global), projects })
      }
      const setMode = (mode) => {
        if (!WORDS_MODES.includes(mode) || mode === state.mode) return
        commit({ ...state, mode })
      }
      const addToGlobal = (id) => {
        const loc = locate(id)
        if (!loc || loc.list !== 'projects') return
        // fresh id: an identical id in both buckets would make insert(id) ambiguous
        commit({ ...state, global: [...state.global, { ...loc.prompt, id: genId() }] })
      }

      // ---- shared-file sync (single instance) ----
      const fromServer = (s) => {
        if (!s || typeof s !== 'object' || Array.isArray(s)) return null
        const mode = WORDS_MODES.includes(s.mode) ? s.mode : 'all'
        const r = Number.isFinite(s.rev) ? s.rev : 0
        const global = normalizePromptList(s.words)
        const projects = {}
        const rp = s.projects && typeof s.projects === 'object' && !Array.isArray(s.projects) ? s.projects : {}
        for (const [dir, list] of Object.entries(rp)) {
          const key = wordsNormalizeProject(dir) ?? String(dir).toLowerCase()
          const items = normalizePromptList(list)
          if (items.length > 0) projects[key] = items
        }
        return { rev: r, mode, global, projects }
      }
      const mergeProjects = (baseP, theirsP, mineP) => {
        const out = {}
        const keys = new Set([...Object.keys(baseP), ...Object.keys(theirsP), ...Object.keys(mineP)])
        for (const k of keys) {
          const items = mergePrompts(baseP[k] ?? [], theirsP[k] ?? [], mineP[k] ?? [])
          if (items.length > 0) out[k] = items
        }
        return out
      }
      const warn = (e) => {
        if (!warned) { warned = true; console.warn('[enkeep] 常用词服务端同步不可用，已退回本地存储', e) }
      }
      const pull = async () => {
        try {
          const res = await fetch(WORDS_SYNC_URL, { headers: WORDS_SYNC_HEADERS })
          if (!res.ok) return
          const data = await res.json()
          const server = fromServer(data && data.state)
          if (!server) return
          if (hydrated && server.rev <= rev) return
          const serverFp = fp(server.mode, server.global, server.projects)
          const dirty = fp(state.mode, state.global, state.projects) !== sentFp
          const base = baseState || { mode: 'all', global: [], projects: {} }
          rev = server.rev
          sentFp = serverFp
          baseState = { mode: server.mode, global: server.global, projects: server.projects }
          hydrated = true
          if (!dirty) {
            commit({ mode: server.mode, global: server.global, projects: server.projects })
            return
          }
          commit({
            mode: state.mode,
            global: mergePrompts(base.global, server.global, state.global),
            projects: mergeProjects(base.projects, server.projects, state.projects),
          })
        } catch (e) { warn(e) }
      }
      const push = async () => {
        const cur = fp(state.mode, state.global, state.projects)
        if (cur === sentFp) return
        const base = baseState || { mode: 'all', global: [], projects: {} }
        try {
          const res = await fetch(WORDS_SYNC_URL, {
            method: 'POST',
            headers: { ...WORDS_SYNC_HEADERS, 'content-type': 'application/json' },
            body: JSON.stringify({ baseRev: rev, mode: state.mode, words: state.global, projects: state.projects }),
          })
          if (!res.ok) return
          const data = await res.json()
          const server = fromServer(data && data.state)
          if (!server) return
          rev = server.rev
          if (data.conflict !== true) {
            sentFp = cur
            baseState = { mode: state.mode, global: state.global, projects: state.projects }
            return
          }
          const mg = mergePrompts(base.global, server.global, state.global)
          const mp = mergeProjects(base.projects, server.projects, state.projects)
          const retry = await fetch(WORDS_SYNC_URL, {
            method: 'POST',
            headers: { ...WORDS_SYNC_HEADERS, 'content-type': 'application/json' },
            body: JSON.stringify({ baseRev: rev, mode: state.mode, words: mg, projects: mp }),
          })
          if (!retry.ok) return
          const rd = await retry.json()
          const rs = fromServer(rd && rd.state)
          if (rs) rev = rs.rev
          const merged = { mode: state.mode, global: mg, projects: mp }
          sentFp = fp(merged.mode, merged.global, merged.projects)
          baseState = merged
          commit(merged)
        } catch (e) { warn(e) }
      }
      const onVisible = () => { if (typeof document === 'undefined' || !document.hidden) pull() }
      const onStorage = (e) => {
        if (e.key === WORDS_GLOBAL_KEY || e.key === WORDS_PROJECT_KEY || e.key === WORDS_MODE_KEY) {
          state = { mode: wordsLoadMode(), global: wordsLoadList(WORDS_GLOBAL_KEY), projects: wordsLoadProjects() }
          sentFp = fp(state.mode, state.global, state.projects)
          notify()
        }
      }
      const start = () => {
        if (started) return
        started = true
        ;(async () => {
          try {
            const res = await fetch(WORDS_SYNC_URL, { headers: WORDS_SYNC_HEADERS })
            if (!res.ok) return
            const data = await res.json()
            if (fromServer(data && data.state) === null) {
              await fetch(WORDS_SYNC_URL + '?migrate=1', {
                method: 'POST',
                headers: { ...WORDS_SYNC_HEADERS, 'content-type': 'application/json' },
                body: JSON.stringify({ mode: state.mode, words: state.global, projects: state.projects }),
              })
            }
            await pull()
            pullTimer = setInterval(() => { if (typeof document === 'undefined' || !document.hidden) pull() }, WORDS_SYNC_POLL_MS)
            if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
            if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)
          } catch (e) { warn(e) }
        })()
      }

      // Insert arbitrary text through the registered composer inserter without
      // requiring an existing library entry (used by unfavorited skill rows).
      const insertContent = (content) => runInserter(content)

      return { subscribe, getSnapshot, registerInserter, insert, insertContent, upsert, remove, resetCount, resetAllCounts, setMode, addToGlobal }
    }
    const wordStore = createWordStore()
    const derivedActivityStore = createDerivedActivityStore()

    // --- Skill catalog: official session-scoped RPC -------------------------
    // One source for both surfaces (sidebar section + composer word panel).
    // The old host route GET /dsh-enkeep-skills only scanned the on-disk roots,
    // so it could not see bundled skills; `ctx.remote.skills.list` returns the
    // exact set the official `/` picker shows for one Session.
    const skillCache = new Map()
    const skillListeners = new Set()
    const skillCatalog = {
      // The inner `remote.skills` service, captured inside the plugin fiber.
      // Cordis guards service property reads against the *calling* fiber, and
      // React effects run outside ours, so the nested service is resolved once
      // at activation and reused (`ctx.remote.skills` needs its own inject
      // declaration, mirroring the official skill plugin).
      api: null,
      setApi(api) { this.api = api || null; skillCache.clear() },
      /** Drop cached entries without notifying (session switch path). */
      clear(sessionId) {
        if (typeof sessionId === 'string' && sessionId !== '') skillCache.delete(sessionId)
        else skillCache.clear()
      },
      /** Drop everything and tell subscribers to refetch (event path). */
      invalidate() {
        skillCache.clear()
        this.notify()
      },
      /** Tell subscribers the catalog is stale; the cache is left untouched. */
      notify() {
        skillListeners.forEach((listener) => {
          try { listener() } catch (error) { console.warn('[enkeep] skill listener failed', error) }
        })
      },
      subscribe(listener) {
        if (typeof listener !== 'function') return () => {}
        skillListeners.add(listener)
        return () => { skillListeners.delete(listener) }
      },
      /**
       * Fetch one session's user-invocable skills. Returns `{ skills, failed }`:
       * `failed` is reserved for real breakage — an aborted request or an empty
       * session id is "no answer", never an error banner.
       */
      async fetch(sessionId, signal) {
        const id = typeof sessionId === 'string' ? sessionId : ''
        if (id === '') return { skills: [], failed: false }
        const cached = skillCache.get(id)
        if (cached) return { skills: cached, failed: false }
        try {
          const api = this.api
          if (!api || typeof api.list !== 'function') return { skills: [], failed: true }
          const result = await api.list({ sessionId: id }, signal)
          if (!result || result.ok !== true) return { skills: [], failed: true }
          const list = result.value && result.value.skills
          if (!Array.isArray(list)) return { skills: [], failed: true }
          const skills = list.filter((s) => s && typeof s.name === 'string' && s.name !== '')
          skillCache.set(id, skills)
          return { skills, failed: false }
        } catch (error) {
          if ((error && error.name === 'AbortError') || (signal && signal.aborted)) {
            return { skills: [], failed: false }
          }
          console.warn('[enkeep] fetch skills failed', error)
          return { skills: [], failed: true }
        }
      },
    }

    /**
     * The single "show me the current list" gesture, shared by both surfaces.
     * Dropping only this session's entry (and notifying) keeps the sidebar and
     * the composer panel from drifting apart — before this existed, the sidebar
     * cleared the cache on refresh while the panel silently read it back, so the
     * panel's refresh button did nothing.
     */
    function refreshSkillsCatalog(sessionId) {
      skillCatalog.clear(sessionId)
      skillCatalog.notify()
    }

    /** `/` picker gesture: slash + name + one space delimits the command. */
    const skillContentOf = (name) => '/' + name + ' '

    const normalizeSkillPath = (value) => String(value == null ? '' : value)
      .replace(/\\/g, '/')
      .replace(/\/+/g, '/')
      .replace(/\/$/, '')
      .toLowerCase()

    /**
     * Project root a skill file belongs to, taken from its own path
     * (`<root>/.dsh/skills/…` or `<root>/.agents/skills/…`). Empty for user-global
     * and bundled skills, which carry no project marker.
     */
    function skillProjectRoot(file) {
      const target = normalizeSkillPath(file)
      const markers = ['/.dsh/skills/', '/.agents/skills/']
      for (let i = 0; i < markers.length; i += 1) {
        const at = target.indexOf(markers[i])
        if (at > 0) return target.slice(0, at)
      }
      return ''
    }

    /**
     * Project skills are the ones whose skill root is the session cwd itself or
     * one of its ancestors: the host resolves a session's project root by walking
     * UP from the cwd (`findProjectRoot`), so a conversation opened from a
     * subdirectory still belongs to the project above it. Everything else —
     * user-global roots, other projects, bundled skills without a path — is
     * global. Case-insensitive, separator-agnostic.
     */
    function classifySkill(skill, cwd) {
      const file = skill && typeof skill.path === 'string' ? skill.path : ''
      if (file === '') return 'global'
      const base = normalizeSkillPath(cwd)
      if (base === '') return 'global'
      const root = skillProjectRoot(file)
      if (root === '') return 'global'
      return base === root || base.indexOf(root + '/') === 0 ? 'project' : 'global'
    }

    // Subscribe helper: prefer React's native external-store hook when available;
    // the fallback works on any React 18 without that export.
    function useExternalStore(store) {
      if (typeof React.useSyncExternalStore === 'function') {
        return React.useSyncExternalStore(store.subscribe, store.getSnapshot)
      }
      const [, force] = React.useState(0)
      React.useEffect(() => store.subscribe(() => force((n) => n + 1)), [store])
      return store.getSnapshot()
    }

    // A word row in the panel: show the FULL content so long multi-line prompts
    // are readable. Marquee on hover reveals the tail when it overflows.
    // Keyword (when present) is shown as a leading tag; it never replaces the
    // body. Label text is shared with the sidebar tab (`promptText`).
    function WordsRow({ prompt, showToGlobal, alreadyGlobal, onInsert, onRemove, onAddToGlobal }) {
      const label = promptText(prompt)
      const [hovered, setHovered] = React.useState(false)
      const [overflow, setOverflow] = React.useState(0)
      const btnRef = React.useRef(null)
      const textRef = React.useRef(null)
      React.useEffect(() => {
        const btn = btnRef.current, text = textRef.current
        if (btn === null || text === null) { setOverflow(0); return }
        setOverflow(hovered ? Math.max(0, text.scrollWidth - btn.clientWidth) : 0)
      }, [hovered])
      const flowDuration = overflow > 0 ? overflow / WORDS_FLOW_SPEED : 0
      const toGlobalIcon = h('svg', { viewBox: '0 0 12 12', width: 12, height: 12, 'aria-hidden': true },
        h('path', { d: 'M6 1.5v6M3.5 4L6 1.5 8.5 4M2 8.5v2h8v-2', stroke: 'currentColor', strokeWidth: 1.2, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' }))
      return h('li', { className: 'ekeep-w-row', onMouseEnter: () => setHovered(true), onMouseLeave: () => setHovered(false) },
        h('button', {
          ref: btnRef, type: 'button', className: 'ekeep-w-word', title: prompt.content,
          onMouseDown: (e) => e.preventDefault(), onClick: () => onInsert(prompt.id),
        }, h('span', {
          ref: textRef, className: 'ekeep-w-wordText',
          style: hovered && overflow > 0 ? {
            transform: 'translateX(-' + overflow + 'px)',
            transitionDuration: flowDuration.toFixed(2) + 's',
            transitionTimingFunction: 'linear',
          } : undefined,
        }, label)),
        showToGlobal && !alreadyGlobal ? h('button', {
          type: 'button', className: 'ekeep-w-toGlobal', title: '添加到全局', 'aria-label': '添加到全局',
          onMouseDown: (e) => e.preventDefault(), onClick: () => onAddToGlobal(prompt.id),
        }, toGlobalIcon) : null,
        h('button', {
          type: 'button', className: 'ekeep-w-del', title: '删除', 'aria-label': '删除',
          onMouseDown: (e) => e.preventDefault(), onClick: () => onRemove(prompt.id),
        }, '×'))
    }

    // Trigger icon: inline SVG bookmark, same 16x16 / 1.5 stroke spec as HeaderIcon.
    function WordsTriggerIcon() {
      return h('svg', {
        width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: false,
      },
        h('path', { d: 'M4 2.75h8a1 1 0 0 1 1 1v9.5l-5-3-5 3v-9.5a1 1 0 0 1 1-1z' }))
    }

    /**
     * CommonWords — the "词" panel on conversation.input.right (session scope).
     * Now a thin view over wordStore: no local library state, no own sync loop.
     */
    function CommonWords({ useInput, inputActions, useSessions, sessionId }) {
      const [open, setOpen] = React.useState(false)
      const [editing, setEditing] = React.useState(false)
      const [draftWord, setDraftWord] = React.useState('')
      const [view, setView] = React.useState('words') // 'words' | 'skills' — panel-local, not persisted
      const [skills, setSkills] = React.useState([])
      const [skillsLoading, setSkillsLoading] = React.useState(false)
      const [skillsRefresh, setSkillsRefresh] = React.useState(0)
      const state = useExternalStore(wordStore)
      const draft = typeof useInput === 'function' ? (useInput((s) => (s === void 0 ? '' : s.draft)) ?? '') : ''
      const cwd = typeof useSessions === 'function'
        ? useSessions((s) => (sessionId === void 0 ? void 0 : s.byId[sessionId]?.cwd))
        : void 0
      const projectKey = wordsNormalizeProject(cwd)
      const projectWords = projectKey === null ? [] : (state.projects[projectKey] ?? [])

      // This slot definitely has inputActions: register it as the store's inserter.
      const draftRef = React.useRef(draft); draftRef.current = draft
      React.useEffect(() => {
        if (typeof inputActions?.setDraft !== 'function') return undefined
        return wordStore.registerInserter((content) => {
          const base = draftRef.current || ''
          const sep = base !== '' && !/\s$/.test(base) ? ' ' : ''
          inputActions.setDraft(base + sep + content)
        })
      }, [inputActions])

      // Mirror of the sidebar's subscription: whoever drops the cache (the other
      // surface's refresh, or an agent-preset/plugin change) also refreshes an
      // already-open skill tab, so the two surfaces cannot show different lists.
      React.useEffect(() => skillCatalog.subscribe(() => setSkillsRefresh((n) => n + 1)), [])

      // Load skills only while the panel is open on the skill tab. Abort on
      // close/tab-switch/session change so a late response never updates state.
      React.useEffect(() => {
        if (!open || view !== 'skills') return undefined
        // Opening the panel is the user's "show me what is there now" gesture,
        // so the shared cache must not answer it with a stale list.
        if (typeof sessionId === 'string' && sessionId !== '') skillCatalog.clear(sessionId)
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null
        let alive = true
        setSkillsLoading(true)
        skillCatalog.fetch(sessionId, ctrl ? ctrl.signal : undefined).then((result) => {
          if (alive) setSkills(result.skills)
        }).finally(() => { if (alive) setSkillsLoading(false) })
        return () => { alive = false; if (ctrl) ctrl.abort() }
      }, [open, view, sessionId, skillsRefresh])

      // Panel positioning: read composer card rect, write ONLY panel's own style.
      const rootRef = React.useRef(null)
      const panelRef = React.useRef(null)
      React.useEffect(() => {
        if (!open || !panelRef.current) return undefined
        const p = panelRef.current, r = rootRef.current
        if (!r) return undefined
        const c = r.closest('[data-composer-card]') || r.closest('[data-composer-seat]') ||
          r.closest('[class*="composer"]') || r.parentElement?.parentElement?.parentElement || r.parentElement
        if (!c) return undefined
        const u = () => {
          const q = c.getBoundingClientRect()
          p.style.left = q.left + 'px'
          p.style.width = q.width + 'px'
          p.style.bottom = (window.innerHeight - q.top + 8) + 'px'
        }
        u()
        window.addEventListener('resize', u)
        return () => window.removeEventListener('resize', u)
      }, [open])

      // close on Esc / outside click
      React.useEffect(() => {
        if (!open) return undefined
        const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); setEditing(false) } }
        const onPointer = (e) => {
          if (rootRef.current !== null && e.target instanceof Node && !rootRef.current.contains(e.target)) {
            setOpen(false); setEditing(false)
          }
        }
        window.addEventListener('keydown', onKey)
        document.addEventListener('mousedown', onPointer)
        return () => {
          window.removeEventListener('keydown', onKey)
          document.removeEventListener('mousedown', onPointer)
        }
      }, [open])

      const visible = React.useMemo(() => {
        if (state.mode === 'global') return state.global
        if (state.mode === 'current') return projectWords
        const seen = new Set(state.global.map((p) => p.id))
        return [...state.global, ...projectWords.filter((p) => !seen.has(p.id))]
      }, [state.mode, state.global, projectWords])

      const addWord = () => {
        const word = draftWord.trim()
        if (word === '') return
        wordStore.upsert({ keyword: '', content: word, useCount: 0 }, state.mode === 'global' ? 'global' : 'project', projectKey)
        setDraftWord(''); setEditing(false)
      }
      const removeWord = (id) => {
        if (state.global.some((p) => p.id === id)) wordStore.remove(id, 'global')
        else if (projectKey !== null) wordStore.remove(id, 'project', projectKey)
      }
      const addToGlobal = (id) => wordStore.addToGlobal(id)

      // A skill is "favorited" once a v2 prompt with content '/name ' exists.
      // The trailing space mirrors the official picker: it delimits the gesture
      // so typing immediately after the chip never merges into the skill name.
      const findSkillPrompt = (name) => {
        const content = skillContentOf(name)
        return state.global.find((p) => p.content === content) ||
          Object.values(state.projects).flat().find((p) => p.content === content)
      }
      const isSkillFavorited = (name) => findSkillPrompt(name) !== undefined
      // Clicking a skill row inserts the gesture immediately — favoriting is
      // optional. Reuse insert() when already favorited so useCount increments;
      // otherwise push the text straight through the shared inserter.
      const insertSkill = (name) => {
        const found = findSkillPrompt(name)
        if (found) wordStore.insert(found.id)
        else wordStore.insertContent(skillContentOf(name))
      }
      const favoriteSkill = (name) => {
        if (isSkillFavorited(name)) return
        wordStore.upsert({ keyword: name, content: skillContentOf(name), useCount: 0 },
          state.mode === 'global' ? 'global' : 'project', projectKey)
      }

      const emptyText = state.mode === 'global' ? '还没有常用词，点击下方按钮添加'
        : state.mode === 'current' ? (projectKey === null ? '当前没有项目' : '当前项目还没有常用词')
          : '还没有任何常用词，点击下方按钮添加'

      const chevron = h('span', {
        className: 'ekeep-w-chevron' + (open ? ' ekeep-w-chevronOpen' : ''),
      }, h('svg', { width: 10, height: 10, viewBox: '0 0 10 10', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, 'aria-hidden': true },
        h('path', { d: 'M2 6l3-3 3 3' })))

      return h('div', { className: 'ekeep-w-root', ref: rootRef },
        h('button', {
          type: 'button', className: 'ekeep-w-trigger', title: '常用词', 'aria-label': '常用词',
          'aria-haspopup': 'listbox', 'aria-expanded': open,
          onMouseDown: (e) => e.preventDefault(),
          onClick: () => { if (open) setEditing(false); setOpen((v) => !v) },
        }, h(WordsTriggerIcon), chevron),
        open ? h('div', { ref: panelRef, className: 'ekeep-w-panel', role: 'listbox', 'aria-label': '常用词' },
          view === 'words' ? (editing ? h('div', { className: 'ekeep-w-addRow' },
            h('input', {
              className: 'ekeep-w-addInput', autoFocus: true, value: draftWord,
              placeholder: '输入词或句子…',
              onChange: (e) => setDraftWord(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter') addWord()
                else if (e.key === 'Escape') { setEditing(false); setDraftWord('') }
              },
            }),
            h('button', { type: 'button', className: 'ekeep-w-addConfirm', disabled: draftWord.trim() === '', onClick: addWord }, '确定'),
            h('button', {
              type: 'button', className: 'ekeep-w-addConfirm',
              onClick: () => { setEditing(false); setDraftWord('') },
            }, '取消')
          ) : visible.length === 0 ? h('div', { className: 'ekeep-w-empty' }, emptyText)
            : h('ul', { className: 'ekeep-w-list' }, visible.map((p) => h(WordsRow, {
              key: p.id, prompt: p,
              showToGlobal: state.mode === 'current',
              alreadyGlobal: state.global.some((g) => g.content === p.content),
              onInsert: (id) => wordStore.insert(id),
              onRemove: removeWord, onAddToGlobal: addToGlobal,
            })))) : null,
          // Skill tab body (independent section; does not touch WORDS_MODES).
          view === 'skills' ? (skillsLoading && skills.length === 0
            ? h('div', { className: 'ekeep-w-empty' }, '正在读取技能…')
            : skills.length === 0
              ? h('div', { className: 'ekeep-w-empty' }, '没有找到可插入的技能（可在设置里检查技能目录）')
              : h('ul', { className: 'ekeep-w-list' }, skills.map((s) => {
                const faved = isSkillFavorited(s.name)
                return h('li', { key: s.name, className: 'ekeep-w-row' },
                  h('button', {
                    type: 'button', className: 'ekeep-w-word ekeep-w-skillName',
                    title: '插入 /' + s.name + (s.description ? ' — ' + s.description : ''),
                    onMouseDown: (e) => e.preventDefault(),
                    onClick: () => insertSkill(s.name),
                  }, '/' + s.name),
                  s.description ? h('span', { className: 'ekeep-w-skillDesc', title: s.description }, s.description) : null,
                  h('div', { className: 'ekeep-w-skillTools' },
                    h('button', {
                      type: 'button', className: 'ekeep-w-fav', disabled: faved,
                      title: faved ? '已加入常用词' : '收藏为常用词（插入 /' + s.name + '）',
                      onMouseDown: (e) => e.preventDefault(),
                      onClick: () => favoriteSkill(s.name),
                    }, faved ? '已收藏' : '＋收藏')))
              }))
          ) : null,
          h('div', { className: 'ekeep-w-actions' },
            // The add/refresh button keeps its original left position via
            // margin-right:auto; views+modes stay grouped on the right so the
            // pre-existing words-panel layout is unchanged.
            view === 'words' ? (!editing ? h('button', {
              type: 'button', className: 'ekeep-w-add',
              onMouseDown: (e) => e.preventDefault(), onClick: () => setEditing(true),
            }, '＋ 添加') : null) : h('button', {
              type: 'button', className: 'ekeep-w-add',
              onMouseDown: (e) => e.preventDefault(),
              onClick: () => { refreshSkillsCatalog(sessionId); setSkillsRefresh((n) => n + 1) },
            }, '↻ 刷新'),
            h('div', { className: 'ekeep-w-views', role: 'group', 'aria-label': '面板分区' },
              [['words', '常用词'], ['skills', '技能']].map(([value, label]) => h('button', {
                key: value, type: 'button',
                className: 'ekeep-w-view' + (view === value ? ' ekeep-w-viewActive' : ''),
                'aria-pressed': view === value, title: label,
                onMouseDown: (e) => e.preventDefault(),
                onClick: () => { setEditing(false); setView(value) },
              }, label))),
            view === 'words' ? h('div', { className: 'ekeep-w-modes', role: 'group', 'aria-label': '显示范围' },
              [['all', '全部'], ['global', '全局'], ['current', '当前']].map(([value, label]) => h('button', {
                key: value, type: 'button',
                className: 'ekeep-w-mode' + (state.mode === value ? ' ekeep-w-modeActive' : ''),
                'aria-pressed': state.mode === value, title: label,
                onMouseDown: (e) => e.preventDefault(), onClick: () => wordStore.setMode(value),
              }, label))) : null
          )
        ) : null)
    }

    /**
     * PromptsPanel — the sidebar "提示词" tab. Read-only list over wordStore,
     * sorted by use count (high → low, id as a stable tie-break). Clicking the
     * row body inserts through the composer dock's inserter, exactly like the
     * word panel; the hover actions edit and delete one entry.
     */
    function PromptsPanel({ hasSession, buckets, filter, onFilter, onInsert, onEdit, onDelete }) {
      const shown = filter === 'project' ? buckets.project
        : filter === 'global' ? buckets.global
          : buckets.all
      let body
      if (shown.length === 0) {
        const note = filter === 'project'
          ? (hasSession ? '当前项目还没有提示词' : '打开一个会话后可看到项目提示词')
          : filter === 'global' ? '还没有全局提示词' : '还没有提示词，点右上角「＋」新增'
        body = h('div', { 'data-enkeep-prompt-note': true }, note)
      } else {
        // 每条只算一次归属，避免在行渲染里对项目桶做一次线性查找（n 条 × n 次）。
        const bucketOf = new Map()
        for (const p of buckets.project) bucketOf.set(p.id, 'project')
        body = h('div', { 'data-enkeep-prompt-list': true }, shown.map((p) => {
          const bucket = bucketOf.get(p.id) || 'global'
          return h('div', {
            key: p.id,
            'data-enkeep-prompt-item': true,
            'data-enkeep-prompt-bucket': bucket,
          },
          h('button', {
            type: 'button',
            'data-enkeep-prompt-main': true,
            title: p.content,
            onMouseDown: (e) => e.preventDefault(),
            onClick: () => onInsert(p),
          },
          h('span', { 'data-enkeep-prompt-name': true }, promptText(p)),
          h('span', { 'data-enkeep-prompt-count': true }, String(p.useCount))),
          h('div', { 'data-enkeep-activity-row-actions': true },
            h('button', {
              type: 'button',
              'data-enkeep-row-action': true,
              'data-enkeep-prompt-action': 'edit',
              title: '修改提示词',
              'aria-label': '修改提示词',
              onMouseDown: (e) => e.preventDefault(),
              onClick: () => onEdit(p, bucket),
            }, h(HeaderIcon, { kind: 'rename' })),
            h('button', {
              type: 'button',
              'data-enkeep-row-action': true,
              'data-enkeep-prompt-action': 'delete',
              title: '删除提示词',
              'aria-label': '删除提示词',
              onMouseDown: (e) => e.preventDefault(),
              onClick: () => onDelete(p, bucket),
            }, h(HeaderIcon, { kind: 'delete' }))))
        }))
      }
      return h('div', { 'data-enkeep-prompt-panel': true },
        h('div', { 'data-enkeep-skill-bar': true, role: 'group', 'aria-label': '提示词范围' },
          [['all', '全部'], ['global', '全局'], ['project', '当前项目']].map(([value, label]) => h('button', {
            key: value,
            type: 'button',
            'data-enkeep-skill-filter': true,
            'data-enkeep-prompt-filter': value,
            'aria-pressed': filter === value ? 'true' : 'false',
            disabled: value === 'project' && !hasSession,
            onClick: () => onFilter(value),
          }, label))),
        body)
    }

    /**
     * PromptEditor — full-area editing surface (the same box the official
     * settings page and the skill viewer take) for creating or rewriting one
     * prompt. Scope is only choosable for a new prompt: moving an existing entry
     * between buckets would silently change who can see it.
     */
    function PromptEditor({ draft, error, onChange, onCancel, onSave }) {
      const bounds = useViewerBounds()
      const style = bounds
        ? {
          left: bounds.left + 'px', top: bounds.top + 'px',
          width: bounds.width + 'px', height: bounds.height + 'px',
        }
        : { left: 0, top: 0, width: '100vw', height: '100vh' }
      const title = draft.id ? '编辑提示词' : '新增提示词'
      return h('div', {
        'data-enkeep-viewer': true,
        'data-enkeep-editor': true,
        style,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': title,
      },
      h('div', { 'data-enkeep-viewer-head': true },
        h('strong', { 'data-enkeep-viewer-title': true }, title),
        h('span', { 'data-enkeep-viewer-path': true }, draft.bucket === 'project' ? '保存到：当前项目' : '保存到：全局'),
        h('button', {
          type: 'button',
          'data-enkeep-viewer-close': true,
          title: '关闭',
          'aria-label': '关闭',
          onClick: onCancel,
        }, '×')),
      h('div', { 'data-enkeep-viewer-body': true },
        h('div', { 'data-enkeep-viewer-inner': true },
          draft.id ? null : h('div', { 'data-enkeep-skill-bar': true, role: 'group', 'aria-label': '保存位置' },
            [['global', '全局'], ['project', '当前项目']].map(([value, label]) => h('button', {
              key: value,
              type: 'button',
              'data-enkeep-skill-filter': true,
              'aria-pressed': draft.bucket === value ? 'true' : 'false',
              disabled: value === 'project' && !draft.canProject,
              onClick: () => onChange({ bucket: value }),
            }, label))),
          h('label', { 'data-enkeep-editor-field': true },
            h('span', { 'data-enkeep-editor-label': true }, '关键词（可留空，列表里显示正文开头）'),
            h('input', {
              type: 'text',
              'data-enkeep-editor-input': true,
              value: draft.keyword,
              placeholder: '例如：代码审查',
              onChange: (e) => onChange({ keyword: e.target.value }),
            })),
          h('label', { 'data-enkeep-editor-field': true },
            h('span', { 'data-enkeep-editor-label': true }, '正文（点击该行时插入输入框的内容）'),
            h('textarea', {
              'data-enkeep-editor-area': true,
              value: draft.content,
              rows: 12,
              placeholder: '把要插入输入框的完整内容写在这里',
              onChange: (e) => onChange({ content: e.target.value }),
            })),
          error ? h('p', { 'data-enkeep-editor-error': true }, error) : null,
          h('div', { 'data-enkeep-modal-actions': true },
            h('button', {
              type: 'button',
              'data-enkeep-modal-secondary': true,
              onClick: onCancel,
            }, '取消'),
            h('button', {
              type: 'button',
              'data-enkeep-modal-primary': true,
              onClick: onSave,
            }, '保存')))))
    }

    /**
     * PromptsEditor — settings-page CRUD over wordStore. Keyword single-line,
     * content multi-line textarea (large text OK), frequency read-only + reset.
     */
    function PromptsEditor({ store }) {
      const state = useExternalStore(store)
      const [editId, setEditId] = React.useState(null) // null=closed | 'new' | prompt id
      const [bucket, setBucket] = React.useState('global')
      const [key, setKey] = React.useState(null)
      const [kw, setKw] = React.useState('')
      const [content, setContent] = React.useState('')
      const [confirmId, setConfirmId] = React.useState(null)

      const rows = React.useMemo(() => {
        const out = []
        state.global.forEach((p) => out.push({ prompt: p, bucket: 'global', key: null, origin: '全局' }))
        for (const [k, list] of Object.entries(state.projects)) {
          list.forEach((p) => out.push({ prompt: p, bucket: 'project', key: k, origin: k }))
        }
        return out
      }, [state.global, state.projects])

      const trimmedKw = kw.trim()
      const duplicate = trimmedKw !== '' && rows.some((r) => r.prompt.id !== editId && r.prompt.keyword.trim() === trimmedKw)
      const beginEdit = (r) => {
        setEditId(r.prompt.id); setBucket(r.bucket); setKey(r.key)
        setKw(r.prompt.keyword); setContent(r.prompt.content); setConfirmId(null)
      }
      const beginNew = () => { setEditId('new'); setBucket('global'); setKey(null); setKw(''); setContent(''); setConfirmId(null) }
      const cancel = () => { setEditId(null); setKw(''); setContent('') }
      const save = () => {
        const c = content.trim()
        if (c === '') return
        const existing = editId !== 'new' ? rows.find((r) => r.prompt.id === editId) : null
        store.upsert({ id: editId === 'new' ? undefined : editId, keyword: trimmedKw, content: c, useCount: existing ? existing.prompt.useCount : 0 }, bucket, key)
        cancel()
      }
      const preview = (s) => {
        const t = String(s || '').replace(/\s+/g, ' ')
        return t.length > 60 ? t.slice(0, 60) + '…' : t
      }
      const removeRow = (r) => {
        if (confirmId === r.prompt.id) { store.remove(r.prompt.id, r.bucket, r.key); setConfirmId(null) }
        else setConfirmId(r.prompt.id)
      }

      return h('div', { className: 'ekeep-p-wrap' },
        h('div', { className: 'ekeep-p-toolbar' },
          h('button', { type: 'button', className: 'ekeep-p-btn ekeep-p-btnPrimary', onClick: beginNew }, '＋ 新增提示词'),
          h('button', { type: 'button', className: 'ekeep-p-btn', onClick: () => store.resetAllCounts() }, '全部频率归零'),
          h('span', { className: 'ekeep-p-count' }, `共 ${rows.length} 条`)),
        editId !== null ? h('div', { className: 'ekeep-p-edit' },
          h('span', { className: 'ekeep-p-fieldlabel' }, '关键字（可选，3~6 字）'),
          h('input', { className: 'ekeep-p-input', value: kw, placeholder: '例：审核', onChange: (e) => setKw(e.target.value) }),
          duplicate ? h('span', { className: 'ekeep-p-dup' }, '关键字与其他条目重复，仍可保存') : null,
          h('span', { className: 'ekeep-p-fieldlabel' }, '内容（支持多行大段文字）'),
          h('textarea', { className: 'ekeep-p-textarea', rows: 5, value: content, placeholder: '输入提示词正文…', onChange: (e) => setContent(e.target.value) }),
          h('div', { className: 'ekeep-p-toolbar' },
            h('button', { type: 'button', className: 'ekeep-p-btn ekeep-p-btnPrimary', disabled: content.trim() === '', onClick: save }, '确定'),
            h('button', { type: 'button', className: 'ekeep-p-btn', onClick: cancel }, '取消'))) : null,
        rows.length === 0 ? h('div', { className: 'ekeep-p-empty' }, '还没有提示词，点“新增提示词”开始。')
          : h('ul', { className: 'ekeep-p-list' }, rows.map((r) => h('li', {
            key: r.bucket + ':' + r.key + ':' + r.prompt.id, className: 'ekeep-p-row',
          },
            h('div', { className: 'ekeep-p-main' },
              h('span', { className: 'ekeep-p-kw', title: r.prompt.keyword || '（无关键字）' }, r.prompt.keyword || '（无关键字）'),
              h('span', { className: 'ekeep-p-prev', title: r.prompt.content }, r.origin + ' · ' + preview(r.prompt.content))),
            h('span', { className: 'ekeep-p-uses' }, String(r.prompt.useCount)),
            h('div', { className: 'ekeep-p-acts' },
              h('button', { type: 'button', className: 'ekeep-p-mini', onClick: () => beginEdit(r) }, '编辑'),
              h('button', { type: 'button', className: 'ekeep-p-mini', onClick: () => store.resetCount(r.prompt.id, r.bucket, r.key) }, '归零'),
              h('button', { type: 'button', className: 'ekeep-p-mini ekeep-p-miniDanger', onClick: () => removeRow(r) },
                confirmId === r.prompt.id ? '确认删除' : '删除')))))
      )
    }

    // --- Shared actions, sidebar root and double-mode surface ----------------
    // These were previously defined inside the floating-strip effect. They are
    // lifted here so the left column can reuse the exact same public services.
    function createEnkeepActions(ctx) {
      const get = (name) => (typeof ctx.get === 'function' ? ctx.get(name) : undefined)
      return {
        openSession: (sessionId) => {
          const uiWorkspace = get('uiWorkspace')
          if (uiWorkspace && typeof uiWorkspace.openSession === 'function') {
            uiWorkspace.openSession(sessionId)
          } else {
            console.warn('[enkeep] uiWorkspace.openSession unavailable; cannot open session', sessionId)
          }
        },
        newSession: (preset, workspaceId) => {
          const uiWorkspace = get('uiWorkspace')
          if (uiWorkspace && typeof uiWorkspace.startSession === 'function') {
            if (preset) {
              if (workspaceId) uiWorkspace.startSession(workspaceId, { agentPreset: preset })
              else uiWorkspace.startSession(undefined, { agentPreset: preset })
            } else uiWorkspace.startSession()
          } else console.warn('[enkeep] uiWorkspace.startSession unavailable')
        },
        addWorkspace: async () => {
          const uiWorkspace = get('uiWorkspace')
          const workspaces = get('workspaces')
          if (!uiWorkspace || typeof uiWorkspace.pickDirectory !== 'function' || !workspaces || typeof workspaces.create !== 'function') {
            console.warn('[enkeep] add-workspace services unavailable'); return
          }
          const path = await uiWorkspace.pickDirectory()
          if (path) await workspaces.create({ path })
        },
        openSettings: () => {
          const layout = get('layout')
          if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(PANEL_ID)
          else console.warn('[enkeep] layout.selectPanel unavailable; cannot open settings panel')
        },
        pinSession: (id) => {
          const uiWorkspace = get('uiWorkspace')
          if (uiWorkspace && typeof uiWorkspace.pinSession === 'function') return uiWorkspace.pinSession(id)
          console.warn('[enkeep] uiWorkspace.pinSession unavailable'); return undefined
        },
        unpinSession: (id) => {
          const uiWorkspace = get('uiWorkspace')
          if (uiWorkspace && typeof uiWorkspace.unpinSession === 'function') return uiWorkspace.unpinSession(id)
          console.warn('[enkeep] uiWorkspace.unpinSession unavailable'); return undefined
        },
        archiveSession: (id, options) => {
          const uiWorkspace = get('uiWorkspace')
          if (uiWorkspace && typeof uiWorkspace.archiveSession === 'function') {
            return uiWorkspace.archiveSession(id, options)
          }
          throw new Error('uiWorkspace.archiveSession 服务不可用')
        },
        renameSession: async (id, title) => {
          const sessionsSvc = get('sessions')
          if (!sessionsSvc || typeof sessionsSvc.using !== 'function') {
            throw new Error('sessions 服务不可用')
          }
          const result = await sessionsSvc.using(id, { source: 'workspaceOperation' }, (ref) => ref.binding.session.rename(title))
          if (result && result.ok === false) throw new Error(result.error && result.error.message ? result.error.message : 'rename rejected')
        },
        deleteWorkspace: async (workspaceId) => {
          const workspaces = get('workspaces')
          if (!workspaces || typeof workspaces.delete !== 'function') {
            throw new Error('workspaces.delete 服务不可用')
          }
          return workspaces.delete(workspaceId)
        },
      }
    }

    // --- Left column surface -------------------------------------------------
    // Structure copied from ds-bot: we never take the `sidebar` single seat. We
    // shadow its CHILD seats so every visible part of the column becomes ours
    // (brand mark, brand name, browsing area, footer action) while the official
    // shell keeps drawing the frame — which is exactly what keeps the native
    // collapse/widen control and the native settings button working.
    const BRAND_FILL = '#3f7fdd'

    function EnkeepMark({ size = 24 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 36 36',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('path', {
          d: 'M10 6.5h16a1.5 1.5 0 0 1 1.5 1.5v21.2a1 1 0 0 1-1.55.83L18 24.1l-7.95 5.93A1 1 0 0 1 8.5 29.2V8A1.5 1.5 0 0 1 10 6.5Z',
          fill: BRAND_FILL,
        }),
        h('path', {
          d: 'm13.4 15.6 3.1 3.1 6.1-6.1',
          fill: 'none',
          stroke: '#ffffff',
          strokeWidth: 2.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }))
    }

    // `sidebar.brand.name` renders inside the official brand container, which
    // already carries the metrics; only weight/size are ours. The data attribute
    // lets the dark-tone rule reach it: it lives outside every own root.
    function EnkeepBrandName() {
      return h('span', { 'data-enkeep-brand': true, style: { fontWeight: 600, fontSize: 14 } }, 'Enkeep')
    }

    function EnkeepWorkspaces({ wide, actions, form, useSessions, useSessionStatus, useWorkspaces }) {
      return h('div', {
        'data-enkeep-sidebar': true,
        'data-collapsed': wide ? undefined : true,
      },
        h(ActivityList, {
          form,
          collapsed: !wide,
          useSessions, useSessionStatus, useWorkspaces,
          openSession: actions.openSession,
          newSession: actions.newSession,
          addWorkspace: actions.addWorkspace,
          openSettings: actions.openSettings,
          pinSession: actions.pinSession,
          unpinSession: actions.unpinSession,
          archiveSession: actions.archiveSession,
          renameSession: actions.renameSession,
          deleteWorkspace: actions.deleteWorkspace,
        }))
    }

    // Single source of truth for the `sidebarMode` field: the footer switch, the
    // surface state machine and the settings page all read it through here
    // (three copies used to drift). Missing form / missing snapshot degrade to
    // the default mode instead of throwing.
    function readSidebarMode(form) {
      const value = (form && typeof form.getSnapshot === 'function' ? form.getSnapshot().value : null) || {}
      return value.sidebarMode === 'official' ? 'official' : 'enkeep'
    }

    // Dark-theme text tone. DSH's dark tokens paint body text #f9fafb on a
    // #151517 canvas, which reads harsher than VS Code's Dark Modern. We do not
    // touch backgrounds: only the text colour of our own surfaces is remapped,
    // through the `--enkeep-fg` variable.
    // `soft` is the arithmetic midpoint of #ebebeb (235,235,235) and #dcdcdc
    // (220,220,220): (235+220)/2 = 227.5 → 228 per channel → #e4e4e4; `dim` is
    // #dcdcdc. `default` maps to the empty string, which means "remove the
    // variable" so the CSS falls back to the official
    // `--dsw-alias-label-primary` token.
    const DARK_TEXT_TONE = { default: '', soft: '#e4e4e4', dim: '#dcdcdc' }
    const DARK_TEXT_TONE_FIELD = 'darkTextTone'
    function readDarkTextTone(form) {
      const value = (form && typeof form.getSnapshot === 'function' ? form.getSnapshot().value : null) || {}
      const tone = value[DARK_TEXT_TONE_FIELD]
      return tone === 'default' || tone === 'dim' || tone === 'soft' ? tone : 'soft'
    }

    // Writes the tone variable, keeps it in sync with the config form and
    // removes it again on dispose (so a disabled plugin leaves the official
    // token in charge). The variable only exists while the dark theme is on:
    // every rule that consumes it falls back to the official token, so light
    // mode never sees a tone colour. Takes an explicit root so it can be
    // exercised without a real document.
    function bindDarkTextTone(root, form) {
      const view = root && root.ownerDocument ? root.ownerDocument : null
      const isDark = () => {
        const body = view && view.body
        return !!(body && typeof body.hasAttribute === 'function' && body.hasAttribute('data-ds-dark-theme'))
      }
      const applyTone = () => {
        try {
          const color = isDark() ? DARK_TEXT_TONE[readDarkTextTone(form)] : ''
          if (color) root.style.setProperty('--enkeep-fg', color)
          else root.style.removeProperty('--enkeep-fg')
        } catch (error) {
          console.warn('[enkeep] dark text tone apply failed:', error)
        }
      }
      applyTone()
      const off = form && typeof form.subscribe === 'function' ? form.subscribe(applyTone) : null
      // The theme attribute is flipped at runtime by the official shell, so the
      // variable has to appear and disappear with it instead of at boot only.
      let observer = null
      try {
        if (view && typeof MutationObserver === 'function' && view.body) {
          observer = new MutationObserver(applyTone)
          observer.observe(view.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
        }
      } catch (error) {
        console.warn('[enkeep] dark text tone watcher failed:', error)
      }
      return () => {
        if (typeof off === 'function') off()
        if (observer) observer.disconnect()
        try {
          root.style.removeProperty('--enkeep-fg')
        } catch (error) {
          /* the root style object is always writable; ignore exotic hosts */
        }
      }
    }

    // The one button that is not a conversation list: it lives in the official
    // footer action list and flips the mode both ways (ds-bot's `BotReturn`
    // seat, kept mounted in both modes). It is icon-only on purpose: the action
    // list is its own row above the native "more" row, and a labelled button
    // would cost the column a full 32px row (see the footer rules above, which
    // pull that row out of flow and pin the icon onto the "more" row).
    function EnkeepSwitch({ form, setSidebarMode }) {
      const [mode, setMode] = React.useState(() => readSidebarMode(form))
      React.useEffect(() => {
        if (!form || typeof form.subscribe !== 'function') return undefined
        const sync = () => setMode(readSidebarMode(form))
        sync()
        return form.subscribe(sync)
      }, [form])
      const enkeep = mode === 'enkeep'
      const label = enkeep ? '切换到官方侧栏' : '切回 Enkeep 左栏'
      return h('button', {
        type: 'button',
        'data-enkeep-switch': true,
        'data-mode': mode,
        title: label,
        'aria-label': label,
        onClick: () => setSidebarMode(enkeep ? 'official' : 'enkeep'),
      },
        h('span', { 'data-enkeep-switch-mark': true }, h(EnkeepMark, { size: 16 })))
    }

    // Config-driven double mode. The mechanism is ds-bot's: registering into a
    // child seat shadows it while mounted, and the official content comes back as
    // soon as the registration is disposed. Our single state source is the
    // volatile `sidebarMode` config field.
    // --- Header mini new-session entries (+A / +S) --------------------------
    // 大行 [data-enkeep-new-row] 里两个 117×38 的按钮占 54px（38 + 12 底边距 +
    // 4 区间距），太占地方。这里把两个入口缩成 22×22 的「+A」「+S」，插进官方
    // logo 行、收起/展开按钮左侧；点击转发到隐藏的大行按钮，复用
    // runAction / busy / selectedWorkspaceId / newSession，不复制业务逻辑。
    // 只有小按钮注入成功才隐藏大行（html[data-enkeep-header-new]）；找不到官方
    // logo 行或收起按钮时保持大行不动，即降级。
    const HEADER_NEW_STYLE_ID = 'enkeep-header-new'
    const HEADER_NEW_CSS = [
      '[data-enkeep-new-mini]{display:flex;align-items:center;gap:4px;height:28px;flex:0 0 auto;}',
      '[data-enkeep-new-mini]>button{box-sizing:border-box;width:22px;height:22px;padding:0;margin:0;',
      'appearance:none;-webkit-appearance:none;border:1px solid var(--dsw-alias-border-l3, rgba(140,140,140,.35));',
      'border-radius:6px;background:transparent;color:inherit;font-size:10px;font-weight:600;line-height:1;',
      'font-family:inherit;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;}',
      '[data-enkeep-new-mini]>button:hover:not(:disabled){background:var(--dsw-alias-button-floating-hover, rgba(140,140,140,.14));}',
      '[data-enkeep-new-mini]>button:active:not(:disabled){transform:translateY(1px);}',
      '[data-enkeep-new-mini]>button:focus-visible{outline:2px solid var(--dsw-alias-state-primary-primary, #4d6bfe);outline-offset:1px;}',
      '[data-enkeep-new-mini]>button:disabled{opacity:.4;cursor:default;}',
      // 大行仅在注入成功后隐藏；注入失败不设该属性，大行保留（回退）。
      'html[data-enkeep-header-new] [data-enkeep-new-row]{display:none;}',
      // 顶行与「对话」段头之间不留空：官方 logo 行自带 margin-bottom:4px，
      // Enkeep 模式下把它归零（官方模式不装这张表，不受影响），配合根节点
      // padding-top:0，段头直接贴着顶行。
      '[class*="_logoRow"]{margin-bottom:0;}',
      // 收起（rail）时：小按钮与整个活动列表一起隐藏——不可见、不可点、无 hover。
      '[class*="_collapsed"] [data-enkeep-new-mini]{display:none!important;pointer-events:none;}',
      '[data-enkeep-sidebar][data-collapsed] [data-enkeep-activity-list]{display:none!important;}',
    ].join('\n')
    const HEADER_NEW_ATTR = 'data-enkeep-header-new'
    const HEADER_NEW_TOGGLE = 'button[aria-label="收起侧边栏"], button[aria-label="打开侧边栏"]'
    const HEADER_NEW_PRESETS = [
      ['assistant', '新建助手模式对话', '+A'],
      ['standard', '新建标准模式对话', '+S'],
    ]

    function installHeaderNewStyle() {
      if (typeof document === 'undefined') return () => {}
      const existing = document.querySelector(`style[data-plugin-css="${HEADER_NEW_STYLE_ID}"]`)
      if (existing) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = 'dsh-enkeep'
      style.dataset.pluginCss = HEADER_NEW_STYLE_ID
      style.textContent = HEADER_NEW_CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    function installHeaderNew() {
      if (typeof document === 'undefined') return () => {}
      const stopStyle = installHeaderNewStyle()
      let host = null
      let rowObs = null
      let busyObs = null
      let raf = 0
      let retryUntil = 0
      let stopped = false

      const bigButton = (preset) => document.querySelector(`[data-enkeep-new="${preset}"]`)
      const findRow = () => {
        const toggle = document.querySelector(HEADER_NEW_TOGGLE)
        return toggle && toggle.parentElement ? toggle.parentElement : null
      }

      const forward = (preset) => {
        const target = bigButton(preset)
        if (!target || target.disabled) return
        target.click()
      }

      const createHost = () => {
        const el = document.createElement('div')
        el.setAttribute('data-enkeep-new-mini', '')
        for (const [preset, label, text] of HEADER_NEW_PRESETS) {
          const button = document.createElement('button')
          button.type = 'button'
          button.setAttribute('data-enkeep-new-mini-preset', preset)
          button.setAttribute('title', label)
          button.setAttribute('aria-label', `${label}（${text}）`)
          button.textContent = text
          button.addEventListener('click', () => forward(preset))
          el.appendChild(button)
        }
        return el
      }

      const syncDisabled = () => {
        if (!host) return
        for (const [preset] of HEADER_NEW_PRESETS) {
          const target = bigButton(preset)
          const button = host.querySelector(`[data-enkeep-new-mini-preset="${preset}"]`)
          if (button) button.disabled = !!(target && target.disabled)
        }
      }

      const bindBusy = () => {
        const row = document.querySelector('[data-enkeep-new-row]')
        if (!row) return
        if (busyObs && busyObs.__row === row) { syncDisabled(); return }
        if (busyObs) busyObs.disconnect()
        busyObs = new MutationObserver(syncDisabled)
        busyObs.__row = row
        busyObs.observe(row, { attributes: true, subtree: true, attributeFilter: ['disabled'] })
        syncDisabled()
      }

      const watchRow = (row) => {
        if (rowObs && rowObs.__row === row) return
        if (rowObs) rowObs.disconnect()
        rowObs = new MutationObserver(() => ensure())
        rowObs.__row = row
        rowObs.observe(row, { childList: true })
      }

      const schedule = () => {
        if (stopped) return
        const now = Date.now()
        if (!retryUntil) retryUntil = now + 2000
        if (now > retryUntil) return
        if (raf) cancelAnimationFrame(raf)
        raf = requestAnimationFrame(() => { raf = 0; ensure() })
      }

      function ensure() {
        if (stopped) return
        const row = findRow()
        const toggle = row && row.querySelector(HEADER_NEW_TOGGLE)
        if (!row || !toggle) { schedule(); return }
        if (!host) host = createHost()
        // 始终紧贴收起按钮左侧：React 重渲染会把我们挪到首位，这里重插。
        if (host.parentElement !== row || host.nextElementSibling !== toggle) {
          row.insertBefore(host, toggle)
        }
        bindBusy()
        watchRow(row)
        if (!document.documentElement.hasAttribute(HEADER_NEW_ATTR)) {
          document.documentElement.setAttribute(HEADER_NEW_ATTR, '')
        }
      }

      ensure()

      return () => {
        stopped = true
        if (raf) cancelAnimationFrame(raf)
        if (rowObs) rowObs.disconnect()
        if (busyObs) busyObs.disconnect()
        if (host && host.parentElement) host.remove()
        document.documentElement.removeAttribute(HEADER_NEW_ATTR)
        stopStyle()
      }
    }

    function createSidebarSurface(ctx, form, actions) {
      let mode = readSidebarMode(form)
      let stopSeats = []
      let stopHeaderNew = null
      const freePriority = (entries, priority) => {
        const taken = entries.map((entry) => (entry.options && entry.options.priority !== undefined ? entry.options.priority : 0) - 1)
        return Math.min(priority, ...taken)
      }
      // `ctx.slots.inject` defers the callback until the seat is declared, so a
      // failing `register` throws *inside* the framework call chain — the guard
      // must sit inside the callback, not around the inject() call. One bad seat
      // then costs only that seat, never the whole client entry.
      const guard = (seat, produce, onFailure) => ctx.slots.inject(seat, () => {
        try {
          return produce()
        } catch (error) {
          console.warn('[enkeep] sidebar seat unavailable:', seat, error)
          if (typeof onFailure === 'function') {
            try { onFailure(error) } catch (nested) { console.warn('[enkeep] seat fallback failed:', nested) }
          }
          return () => {}
        }
      })
      // Register a shadow of `seat`; `entries()` only reports what is currently
      // declared by others, so the priority is recomputed per seat.
      const shadow = (seat, component, options = {}, onFailure) => guard(seat, () => ctx.slots.register(Object.assign({
        name: seat,
        priority: freePriority(typeof ctx.slots.entries === 'function' ? ctx.slots.entries(seat) : [], -100),
      }, options), component), onFailure)
      const mount = () => {
        document.documentElement.setAttribute('data-enkeep-surface', '')
        // If the browsing-area seat cannot be taken, the marker would keep hiding
        // the official panel rows and new-session row while the official list is
        // what actually renders — a half-stripped sidebar. Dropping the marker
        // degrades to the plain official sidebar instead.
        const releaseSurface = () => { document.documentElement.removeAttribute('data-enkeep-surface') }
        stopSeats = [
          shadow('sidebar.brand.mark', EnkeepMark),
          shadow('sidebar.brand.name', EnkeepBrandName),
          shadow('sidebar.workspaces', (props) => h(EnkeepWorkspaces, {
            wide: props.wide !== false,
            form: props.form,
            actions: props.actions,
            useSessions: props.useSessions,
            useSessionStatus: props.useSessionStatus,
            useWorkspaces: props.useWorkspaces,
          }), { inject: () => ({ form, actions }) }, releaseSurface),
        ]
        stopHeaderNew = installHeaderNew()
      }
      const unmount = () => {
        document.documentElement.removeAttribute('data-enkeep-surface')
        const stops = stopSeats
        stopSeats = []
        stops.forEach((stop) => { if (typeof stop === 'function') stop() })
        if (stopHeaderNew) {
          const stop = stopHeaderNew
          stopHeaderNew = null
          stop()
        }
      }
      const reconcile = () => {
        if (mode === 'enkeep') {
          if (stopSeats.length === 0) mount()
        } else {
          unmount()
        }
      }
      function setMode(next) {
        if (next !== 'enkeep' && next !== 'official') return
        const previous = mode
        if (previous === next) return
        mode = next
        reconcile()
        // Roll back the UI if the write is rejected *or* throws: without the
        // catch the switch could show official mode while the config still says
        // enkeep (and the rejection would surface as an unhandled promise).
        const rollback = () => {
          if (mode !== next) return
          mode = previous
          reconcile()
        }
        Promise.resolve()
          .then(() => form.set('sidebarMode', next))
          .then((accepted) => { if (!accepted) rollback() })
          .catch((error) => {
            console.warn('[enkeep] sidebarMode write failed:', error)
            rollback()
          })
      }
      const stopSub = form.subscribe(() => {
        const next = readSidebarMode(form)
        if (next === mode) return
        mode = next
        reconcile()
      })
      reconcile()
      // Mounted once, independent of mode: without it official mode would be a
      // one-way door (the config is persisted, so a reload keeps it).
      // The `data-enkeep-switch-seat` marker is what lets the footer CSS pull
      // the action row out of flow; it is set before the seat is registered
      // (so the first paint already has no extra row) and removed again on
      // dispose — or immediately if the registration throws, so a failed seat
      // never leaves the official footer restyled.
      const stopSwitch = guard('sidebar.footer.action', () => {
        document.documentElement.setAttribute('data-enkeep-switch-seat', '')
        try {
          const stop = ctx.slots.register({
            name: 'sidebar.footer.action',
            id: 'enkeep-switch',
            order: -300,
            inject: () => ({ form, setSidebarMode: setMode }),
          }, EnkeepSwitch)
          return () => {
            if (typeof stop === 'function') stop()
            document.documentElement.removeAttribute('data-enkeep-switch-seat')
          }
        } catch (error) {
          document.documentElement.removeAttribute('data-enkeep-switch-seat')
          throw error
        }
      })
      return {
        setMode,
        dispose() {
          stopSub()
          unmount()
          stopSwitch()
        },
      }
    }


    // --- Settings UI: side tab bar, one independent config page per feature ---
    // Both the center panel (gear "设置" / plugin detail) and the global settings
    // section share this tabbed body so every feature gets its own page instead
    // of everything being crammed together.
    const SETTINGS_TABS = [
      { id: 'prompts', label: '常用提示词' },
      { id: 'width', label: '聊天宽度' },
      { id: 'activity', label: '活动左栏' },
      { id: 'display', label: '显示与快捷栏' },
    ]

    function EnkeepSettingsBody({ form, store }) {
      const [tab, setTab] = React.useState('prompts')
      const [, force] = React.useState(0)
      React.useEffect(() => form.subscribe(() => force((n) => n + 1)), [form])
      const value = form.getSnapshot().value || {}
      const sidebarMode = readSidebarMode(form)
      const darkTone = readDarkTextTone(form)
      const showWords = value.showCommonWords !== false
      const showRequirements = value.showRequirements !== false
      const showSendMode = value.showSendModeButtons !== false
      const wide = value.chatWidth === 'wide'
      const hoursRaw = Number(value.activityWindowHours)
      const hours = Number.isFinite(hoursRaw) && hoursRaw >= 1 ? hoursRaw : 24
      const limitRaw = Number(value.activityItemLimit)
      const itemLimit = Number.isFinite(limitRaw) && limitRaw >= 1 && limitRaw <= 200 ? Math.trunc(limitRaw) : DEFAULT_ITEM_LIMIT
      const dispatchRaw = Number(value.dispatchItemLimit)
      const dispatchLimit = Number.isFinite(dispatchRaw) && dispatchRaw >= 1 && dispatchRaw <= 200 ? Math.trunc(dispatchRaw) : DEFAULT_DISPATCH_LIMIT
      const busy = React.useRef(false)
      // 配置写入串行化：不丢操作（旧实现 busy 时直接 return，快速改两个框
      // 会吞掉后一次），也不并发写同一个配置。
      const pendingWrite = React.useRef(Promise.resolve())
      const set = (field, v) => {
        pendingWrite.current = pendingWrite.current.then(async () => {
          busy.current = true
          try { await form.set(field, v) } finally { busy.current = false; force((n) => n + 1) }
        }).catch(() => {})
        return pendingWrite.current
      }
      // 数字输入框统一改为「本地草稿 + 失焦/回车提交」。
      // 旧实现 onChange 里直接 form.set + force：每敲一个字符就写一次配置并
      // 重渲染整个设置页，且 busy 期间按键被 return 吞掉 —— 这就是卡顿和
      // 输入丢字的原因。现在输入过程只动本地 draft，不触发任何写入/重渲染；
      // 失焦或回车才提交一次。开关/二选一按钮是单次点击，保持即时生效。
      const [draft, setDraft] = React.useState({})
      const draftText = (field, fallback) => (draft[field] !== undefined ? draft[field] : String(fallback))
      const editDraft = (field, text) => setDraft((d) => ({ ...d, [field]: text }))
      const commitDraft = (field, min, max, current) => {
        const raw = draft[field]
        if (raw === undefined) return
        setDraft((d) => {
          if (d[field] === undefined) return d
          const next = { ...d }
          delete next[field]
          return next
        })
        const n = Number(raw)
        if (raw.trim() === '' || !Number.isFinite(n)) return
        const next = Math.trunc(Math.min(max, Math.max(min, n)))
        if (next === current) return
        set(field, next)
      }
      const numInput = (field, min, max, current) => h('input', {
        type: 'number', min, max, step: 1,
        value: draftText(field, current),
        disabled: busy.current,
        style: numStyle,
        onChange: (e) => editDraft(field, e.target.value),
        onBlur: () => commitDraft(field, min, max, current),
        onKeyDown: (e) => { if (e.key === 'Enter') e.currentTarget.blur() },
      })
      const numStyle = { width: 72, padding: '4px 6px', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l3)', background: 'transparent', color: 'inherit' }
      const choice = (active, label, onClick) => h('button', {
        type: 'button', disabled: busy.current, onClick, 'aria-pressed': active === true,
        style: { padding: '6px 14px', borderRadius: 6, border: '1px solid var(--dsw-alias-border-l3)', background: active ? 'var(--dsw-alias-bg-layer-2)' : 'transparent', color: 'inherit', cursor: 'pointer' },
      }, label)

      let pane
      if (tab === 'prompts') {
        pane = h(PromptsEditor, { store })
      } else if (tab === 'width') {
        pane = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h('div', { style: { fontWeight: 600 } }, '聊天区宽度'),
          h('p', { style: { opacity: 0.75, lineHeight: 1.6, margin: 0 } }, '窄屏使用原生布局；宽屏去掉 920px 上限，并按可用列宽自适应。'),
          h('div', { style: { display: 'flex', gap: 8 } },
            choice(!wide, '窄屏', () => set('chatWidth', 'narrow')),
            choice(wide, '宽屏', () => set('chatWidth', 'wide'))),
          h('p', { style: { fontSize: 12, opacity: 0.6, margin: 0 } }, `当前：${wide ? '宽屏' : '窄屏'}。设置保存在插件配置中，重启后保持。`))
      } else if (tab === 'activity') {
        pane = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h('div', { style: { fontWeight: 600 } }, '活动左栏'),
          h('div', null,
            h('div', { style: { marginBottom: 6 } }, '左栏模式（两种模式均可在此切回）'),
            h('div', { style: { display: 'flex', gap: 8 } },
              choice(sidebarMode === 'enkeep', 'Enkeep 左栏', () => set('sidebarMode', 'enkeep')),
              choice(sidebarMode === 'official', '官方侧栏', () => set('sidebarMode', 'official'))),
            h('p', { style: { fontSize: 12, opacity: 0.6, margin: '6px 0 0' } },
              'Enkeep 模式下不显示官方面板行（含定时任务总览入口）；需要时切官方侧栏即可恢复。')),
          h('div', { style: { fontWeight: 600 } }, '深色文字亮度'),
          h('div', null,
            h('div', { style: { marginBottom: 6 } }, '侧栏与技能查看器的正文颜色'),
            h('div', { style: { display: 'flex', gap: 8 } },
              choice(darkTone === 'default', '跟随 DSH', () => set(DARK_TEXT_TONE_FIELD, 'default')),
              choice(darkTone === 'soft', '柔和', () => set(DARK_TEXT_TONE_FIELD, 'soft')),
              choice(darkTone === 'dim', '更柔和', () => set(DARK_TEXT_TONE_FIELD, 'dim'))),
            h('p', { style: { fontSize: 12, opacity: 0.6, margin: '6px 0 0' } },
              '仅深色主题生效：DSH 默认正文接近纯白，与 VS Code Dark Modern 相比偏刺眼。浅色主题不受影响。')),
          h('div', { style: { fontWeight: 600 } }, '会话时间窗'),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', null, '时间窗（小时）'),
            numInput('activityWindowHours', 1, 720, hours),
            h('span', { style: { fontSize: 12, opacity: 0.6 } }, '列出更新于该时长内 / 运行中 / 未读的会话')),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', null, '普通会话最多显示（1~200）'),
            numInput('activityItemLimit', 1, 200, itemLimit),
            h('span', { style: { fontSize: 12, opacity: 0.6 } }, '上区对话列表最多列出 N 个普通会话；置顶会话全部显示、不占这个名额')),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', null, '外派列表最多显示（1~200）'),
            numInput('dispatchItemLimit', 1, 200, dispatchLimit),
            h('span', { style: { fontSize: 12, opacity: 0.6 } }, '外派子树每条父对话的显示上限（默认 10，与上方会话数互不影响）')))
      } else {
        pane = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14 } },
          h('div', { style: { fontWeight: 600 } }, '显示与快捷栏'),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('input', { type: 'checkbox', checked: showWords, onChange: (e) => set('showCommonWords', e.target.checked) }),
            h('span', null, '显示常用词按钮（输入框右侧）')),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('input', { type: 'checkbox', checked: showRequirements, onChange: (e) => set('showRequirements', e.target.checked) }),
            h('span', null, '显示要求按钮（输入框右侧）')),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('input', { type: 'checkbox', checked: showSendMode, onChange: (e) => set('showSendModeButtons', e.target.checked) }),
            h('span', null, '在发送按钮旁显示互补发送按钮（插话/排队）')))
      }

      return h('div', { className: 'ekeep-set-body' },
        h('nav', { className: 'ekeep-set-tabs' }, SETTINGS_TABS.map((t) => h('button', {
          key: t.id, type: 'button',
          className: 'ekeep-set-tab' + (tab === t.id ? ' ekeep-set-tabActive' : ''),
          onClick: () => setTab(t.id),
          title: t.label,
        }, t.label))),
        h('div', { className: 'ekeep-set-pane' }, pane))
    }

    // Center-column panel opened by the activity list gear ("设置") and the
    // plugin-detail action. onClose calls layout.selectPanel(null) -> conversation.
    function EnkeepPanel({ form, store, onClose }) {
      return h('div', { className: 'ekeep-set-root' },
        h('div', { className: 'ekeep-set-head' },
          h('span', { className: 'ekeep-set-title' }, 'Enkeep 设置'),
          typeof onClose === 'function'
            ? h('button', { type: 'button', className: 'ekeep-set-close', onClick: onClose, title: '关闭设置（返回对话）', 'aria-label': '关闭设置' }, '✕')
            : null),
        h(EnkeepSettingsBody, { form, store }))
    }

    // Global settings-page section reuses the same tabbed body.
    function EnkeepSettings({ form, store }) {
      return h(EnkeepSettingsBody, { form, store })
    }

    return {
      // Service names taken from the client context (not package names — those
      // belong in dsh.client.inject). 'layout' is acquired lazily via ctx.inject.
      inject: ['slots', 'configForms', 'conversation', 'sessions', 'remote', 'remote.skills'],
      apply(ctx) {

        const form = ctx.configForms.get(NAMESPACE)

        // (0a) Dark text tone → one root variable. The viewer is a portal on
        // <body> while the sidebar lives inside the shell, so a variable on
        // :root reaches both without threading a prop through two component
        // trees. `default` removes the property entirely, which lets the CSS
        // fall back to the official `--dsw-alias-label-primary` token.
        // `bindDarkTextTone` owns the write/subscribe/cleanup so the same code
        // path can be unit-tested against a fake root and fake form.
        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          return bindDarkTextTone(document.documentElement, form)
        }, 'enkeep: dark-text-tone')

        // (0) Skill catalog source + event-driven invalidation. Both `remote`
        // and `remote.skills` are declared in `inject` above (the official
        // skill plugin declares the same pair); Cordis resolves the property
        // against the fiber that reads it, so the nested service is captured
        // here once and the React surfaces only ever touch the captured object.
        skillCatalog.setApi(ctx.remote && ctx.remote.skills)
        ctx.effect(() => () => skillCatalog.setApi(null), 'enkeep: skills-source')
        ctx.effect(() => {
          const offs = []
          const on = (event) => {
            try {
              if (typeof ctx.on === 'function') {
                const off = ctx.on(event, () => skillCatalog.invalidate())
                if (typeof off === 'function') offs.push(off)
              }
            } catch (error) {
              console.warn('[enkeep] skill invalidation subscribe failed:', event, error)
            }
          }
          on('agent-preset/selected')
          on('plugin-manager/changed')
          // A reconnect can land on a different skill set; the cached lists from
          // the previous connection must not survive it.
          on('connection/reset')
          return () => offs.forEach((off) => { try { off() } catch (error) { /* ignore */ } })
        }, 'enkeep: skills-invalidation')

        // (1) Chat width: insert/remove a <style> tag that overrides the
        // conversation body variable directly (stable selector, no hash).
        ctx.effect(() => {
          let disposeWidth = null
          const applyWidth = () => {
            const value = form.getSnapshot().value || {}
            const wantWide = value.chatWidth === 'wide'
            if (wantWide && disposeWidth === null) {
              disposeWidth = installWideStyle()
            } else if (!wantWide && disposeWidth !== null) {
              const stop = disposeWidth
              disposeWidth = null
              stop()
            }
          }
          applyWidth()
          const stopSub = form.subscribe(applyWidth)
          return () => { stopSub(); disposeWidth?.() }
        }, 'enkeep: width')

        // (1b) Optional git-panel split handle: inert when git-panel is absent.
        ctx.effect(() => {
          const stopStyle = installGitPanelStyle()
          const stopSplit = setupGitPanelSplit()
          return () => { stopSplit(); stopStyle() }
        }, 'enkeep: gitpanel-split')

        // (2) Center panel (still available via Settings → plugins → 打开 Enkeep).
        // No sidebar.panellist row: the user asked for no panel rows.
        if (typeof ctx.inject === 'function') {
          ctx.inject(['layout'], (layoutCtx) =>
            layoutCtx.slots.inject('main', () => {
              const closePanel = () => {
                const l = layoutCtx.layout
                if (l && typeof l.selectPanel === 'function') l.selectPanel(null)
              }
              const unregisterPage = layoutCtx.slots.register({
                name: 'main',
                key: PANEL_ID,
                inject: () => ({ form, store: wordStore, onClose: closePanel }),
              }, ({ form: f, store: s, onClose }) => h(EnkeepPanel, { form: f, store: s, onClose }))

              // Explicit "open" action on our plugin detail page stays intact.
              const stopActions = layoutCtx.slots.inject('plugins.detail.actions', () =>
                layoutCtx.slots.register({
                  name: 'plugins.detail.actions',
                  id: 'enkeep-open',
                  order: 20,
                  inject: () => ({ onOpen: () => layoutCtx.layout.selectPanel(PANEL_ID) }),
                }, ({ onOpen }) => h('button', { type: 'button', onClick: onOpen }, '打开 Enkeep')))

              return () => {
                stopActions()
                unregisterPage()
              }
            }))
        }

        // (3) Left column surface + last-prompt dock. The floating shell.overlay
        // strip is gone; we shadow the official `sidebar.workspaces` seat instead
        // (ds-bot structure) and keep the official sidebar shell untouched.
        ctx.effect(() => {
          const stopStyle = installActivityStyle()
          const actions = createEnkeepActions(ctx)
          const surface = createSidebarSurface(ctx, form, actions)
          // Last-prompt bar stays in the additive dock slot — do not remove.
          const stopDock = ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
            name: 'conversation.input.dock',
            id: 'enkeep-last-prompt',
            order: 200, // after git chip (100) / task bar → closest to input
          }, () => h(LastPromptDockBar)))
          return () => { surface.dispose(); stopDock(); stopStyle() }
        }, 'enkeep: sidebar surface')

        // (3a) Last user prompt bar stylesheet: idempotent install + dispose.
        // The bar DOM itself is a React component registered into the additive
        // conversation.input.dock list slot (see the activity list effect above)
        // and lives in normal document flow, so it never overlaps other plugins
        // and is never clobbered by official message-list re-renders. Observer +
        // text extraction live in the component; this effect only owns the CSS.
        ctx.effect(() => {
          const stopStyle = installLastPromptStyle()
          return () => { stopStyle() }
        }, 'enkeep: last prompt bar')

        // (3a-requirements) 「要求」入口：输入框右侧 28px 按钮（order 29，紧挨
        // 常用词），点击弹全宽浮层，`当前对话 / 全局` 两页签。数据：会话投影 +
        // 全局路由；配置 showRequirements 控制按钮显示。旧的 dock 独立行已移除。
        ctx.effect(() => {
          const stopStyle = installRequirementsStyle()
          const reqForm = ctx.configForms && typeof ctx.configForms.get === 'function'
            ? ctx.configForms.get(NAMESPACE) : undefined
          let stopButton = null
          const sync = () => {
            const want = reqForm === undefined
              ? true
              : (reqForm.getSnapshot().value || {}).showRequirements !== false
            if (want && stopButton === null) {
              stopButton = ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
                name: 'conversation.input.right',
                id: 'enkeep-requirements',
                order: 29,
              }, (props) => h(RequirementsButton, {
                sessionId: props.sessionId,
                useProjection: props.useProjection,
              })))
            } else if (!want && stopButton !== null) {
              const stop = stopButton
              stopButton = null
              stop()
            }
          }
          const stopSub = reqForm === undefined ? null : reqForm.subscribe(sync)
          sync()
          return () => {
            if (typeof stopSub === 'function') stopSub()
            if (typeof stopButton === 'function') stopButton()
            stopStyle()
          }
        }, 'enkeep: requirements button')

        // (3a-mermaid) Mermaid diagram fit: unconditional <style> install.
        // Matches only .dsh-mmd* elements produced by dsh-mermaid; a dead
        // rule set when that plugin is absent. No config switch by design.
        ctx.effect(() => {
          const stopStyle = installMermaidFitStyle()
          return () => { stopStyle() }
        }, 'enkeep: mermaid fit')

        // (3b) Header title: prefix the NATIVE current crumb with the workspace
        // dir and enlarge it in place (done by HEADER_CSS). We register an
        // empty-render driver in the additive LIST slot
        // "conversation.session.header.actions" purely to get reactive session
        // data for the prefix string — it adds no visible entry to the header.
        // NOTE: never use "conversation.session.header.lineage" — it is
        // kind:"single", is already registered by
        // @deepseek-ai/dsh-client-ui-subagent, and a second registration at the
        // same priority throws, which fails that entry at web boot
        // ("1 entry did not activate"). Style/disposer are idempotent.
        ctx.effect(() => {
          const stopStyle = installHeaderStyle()
          const stopCompactStyle = installCompactHeaderStyle()
          const stopHeader = ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
            name: 'conversation.session.header.actions',
            id: 'enkeep-header-title',
            order: 5,
            inject: () => ({}),
          }, (props) => h(HeaderTitle, {
            useSessions: props.useSessions,
            sessionId: props.sessionId,
          })))
          return () => {
            stopHeader()
            stopStyle()
            stopCompactStyle()
            if (typeof document !== 'undefined') {
              document.documentElement.style.removeProperty('--enkeep-dir-prefix')
              document.documentElement.style.removeProperty('--enkeep-tabs-left')
              document.documentElement.style.removeProperty('--enkeep-tabs-shift')
            }
          }
        }, 'enkeep: header title')

        // (3a-2) Stats dock relocation: the composer's stats row (turn/step,
        // tokens, context %) is official DOM, so it cannot be re-rendered in
        // the header. We pin it into the header's right band with measured CSS
        // vars and let the composer lose 26px at the bottom. See
        // docs/DOCK-STATS-TO-HEADER-PLAN.md for the acceptance numbers.
        ctx.effect(() => {
          const stopStyle = installStatsDockStyle()
          const stopMeasure = startStatsDockMeasure()
          return () => { stopMeasure(); stopStyle() }
        }, 'enkeep: stats dock')

        // (3c) Derived-task stats chip in the SAME additive header.actions list,
        // order 25 -> right after job-list (20). Never register lineage.
        ctx.effect(() => {
          const stopStyle = installTaskStatsStyle()
          const stopChip = ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
            name: 'conversation.session.header.actions',
            id: 'enkeep-assistant-task-stats',
            order: 25,
          }, (props) => h(AssistantTaskStats, { sessionId: props.sessionId })))
          return () => { stopChip(); stopStyle() }
        }, 'enkeep: assistant task stats')

        // (4) Settings page entry with toggles + activity window input.
        ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'enkeep',
          order: 30,
          label: 'Enkeep',
          inject: () => ({ form, store: wordStore }),
        }, ({ form: f, store: s }) => h(EnkeepSettings, { form: f, store: s }))), 'enkeep: settings')

        // (5) Composer dock: no UI of our own any more (the prompt list moved
        // into the sidebar as a third tab). The seat stays registered because it
        // hosts the wordStore inserter that the word panel, the sidebar prompt
        // tab and the skill rows insert through — and it registers
        // unconditionally, unlike the word panel which the user can switch off.
        // Standard props (useInput / inputActions) are auto-injected into
        // session-scope entries.
        ctx.effect(() => {
          const stopStyle = installCurrentStyle()
          const stopDock = ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
            name: 'conversation.input.dock',
            id: 'enkeep-composer-dock',
            order: -1,
          }, (props) => h(ComposerDock, {
            useInput: props.useInput,
            inputActions: props.inputActions,
          })))
          return () => { stopDock(); stopStyle() }
        }, 'enkeep: composer dock')

        // (6) Common words: trigger + panel on the composer's trailing side.
        // conversation.input.right is a session-scope list slot; useInput /
        // inputActions / useSessions / sessionId are standard injected props.
        ctx.effect(() => {
          const stopStyle = installWordsStyle()
          let stopWords = null
          const sync = () => {
            const want = (form.getSnapshot().value || {}).showCommonWords !== false
            if (want && stopWords === null) {
              stopWords = ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
                name: 'conversation.input.right',
                id: 'enkeep-common-words',
                order: 30,
              }, (props) => h(CommonWords, {
                useInput: props.useInput,
                inputActions: props.inputActions,
                useSessions: props.useSessions,
                sessionId: props.sessionId,
              })))
            } else if (!want && stopWords !== null) {
              const stop = stopWords
              stopWords = null
              stop()
            }
          }
          const stopSub = form.subscribe(sync)
          sync()
          return () => { stopSub(); stopWords?.(); stopStyle() }
        }, 'enkeep: common words')

        // (7) Alternate send button: one button beside the native Send button,
        // submitting the mode opposite to the configured busy-Enter preference.
        // The official preference lives in the 'ui-conversation' settings form;
        // subscribe so the button label/mode follow config changes live.
        ctx.effect(() => {
          const convForm = ctx.configForms && typeof ctx.configForms.get === 'function'
            ? ctx.configForms.get('ui-conversation') : undefined
          let stopButton = null
          const sync = () => {
            const want = (form.getSnapshot().value || {}).showSendModeButtons !== false
            if (want && stopButton === null) {
              stopButton = ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
                name: 'conversation.input.right',
                id: 'enkeep-alternate-send',
                order: 31,
                // Resolve the session shell from the public session service — the
                // same shell the native Send button drives. Never the bar's private
                // `keyboard` inject, which is not handed to child slots.
                inject: (sessionId) => {
                  let shell
                  try {
                    const actx = ctx.sessions.scope(sessionId)
                    const conv = actx && actx.get('conversation')
                    shell = conv && conv.input && conv.input.for(actx)
                  } catch (e) {
                    shell = undefined
                  }
                  return { shell }
                },
              }, (props) => h(AlternateSendSlot, {
                shell: props.shell,
                convForm,
                useInput: props.useInput,
                useSessionStatus: props.useSessionStatus,
                useSession: props.useSession,
                sessionId: props.sessionId,
              })))
            } else if (!want && stopButton !== null) {
              const stop = stopButton
              stopButton = null
              stop()
            }
          }
          const stopSub = form.subscribe(sync)
          sync()
          return () => { stopSub(); stopButton?.() }
        }, 'enkeep: alternate send')
      },
    }
  },
})
