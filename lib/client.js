/**
 * dsh-open-native — 客户端半区。
 *
 * 干两件事，都是「点一下不该在 DSH 里打开，而该交给系统」的那类：
 *
 * ① 交付卡片（`present` 出来的文件）—— `@deepseek-ai/dsh-client-ui-deliverables`
 *    把卡片铺成一个 `cardPreview` 按钮，点击默认在右侧边栏预览，DSH 没有开关能改。
 *    卡片按钮的 `title` 上挂的正是解析后的绝对路径
 *    （`resolveWorkspacePath(cwd, file.path)`），原生打开走宿主的
 *    `session.openWorkspacePath`。所以拦下这次点击：读路径 → preventDefault →
 *    改调宿主，交给系统默认程序（.xlsx → WPS）。
 *
 * ② 正文里的链接 —— 点 `<a href="http(s)://…">` 时交给**系统默认浏览器**，
 *    不再落到 DSH 的内置浏览器侧边栏。用的是和 DSH 自己「在外部打开」按钮
 *    完全同一套做法：`window.open(url, "_blank", "noopener,noreferrer")`。
 *
 * 保留原行为的办法：按住 Shift（或 Ctrl / Alt / Cmd）点击，仍然走 DSH 原本的处理。
 *
 * 只接管这两类。卡片右下角的动作按钮（打开（默认）/ 在文件夹中显示）、站内锚点
 * （`#foo`）、内部路由链接，一律放行。
 */
window.__ModuleLoader__.load({
  id: "dsh-open-native",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const NS = "dsh-open-native";

    /** 需要的客户端服务：会话 Remote —— 文件的原生打开走它。 */
    const inject = ["remote", "remote.session"];

    /** 交付卡片容器标记，由 ui-deliverables 自己打在 div 上。 */
    const CARD_SELECTOR = "[data-presented-file]";

    /** 卡片里铺满整块的预览按钮：CSS module 类名形如 `<hash>_cardPreview`。 */
    const PREVIEW_BUTTON_SELECTOR = 'button[class*="cardPreview"]';

    /**
     * 绝对路径的样子：盘符（`C:\` / `C:/`）、UNC（`\\`）或 POSIX 根（`/`）。
     * 只认这个，才不会把 title 上的普通文案当成路径去打开。
     */
    const ABSOLUTE_PATH = /^(?:[A-Za-z]:[\\/]|\\\\|\/)/;

    /**
     * 要交给系统默认浏览器的链接。
     *
     * 只认 `http:` / `https:` / `mailto:` —— 站内锚点（`#foo`）、相对路径、
     * 应用内部路由一律不碰，交回 DSH 自己处理。
     */
    const EXTERNAL_URL = /^(?:https?:\/\/|mailto:)/i;

    /** 按住这些修饰键点击，保持 DSH 原来的行为。 */
    const PASSTHROUGH_MODIFIERS = ["shiftKey", "ctrlKey", "altKey", "metaKey"];

    /**
     * 读一个元素 `title` 上的绝对路径。
     * @param element - 目标元素，允许为 null。
     * @returns 绝对路径；不是路径（或没有 title）时返回 null。
     */
    function pathOf(element) {
      const title = element === null ? null : element.getAttribute("title");
      return title !== null && ABSOLUTE_PATH.test(title) ? title : null;
    }

    /**
     * 读一个 `<a>` 上要交给系统浏览器的链接。
     * @param anchor - 锚元素。
     * @returns 外链 URL；不是外链时返回 null。
     */
    function urlOf(anchor) {
      const href = anchor.getAttribute("href");
      if (href === null) return null;
      const trimmed = href.trim();
      return EXTERNAL_URL.test(trimmed) ? trimmed : null;
    }

    /**
     * 找卡片上那个「点了会预览」的按钮。
     *
     * 首选 CSS module 类名；DSH 若改了类名，退回「第一个 title 是绝对路径的按钮」，
     * 这样插件不会因为一次样式重构就整个失效。
     * @param card - 交付卡片容器。
     * @returns 预览按钮；找不到返回 null。
     */
    function findPreviewButton(card) {
      const byClassName = card.querySelector(PREVIEW_BUTTON_SELECTOR);
      if (byClassName !== null) return byClassName;
      for (const candidate of card.querySelectorAll("button[title]")) {
        if (pathOf(candidate) !== null) return candidate;
      }
      return null;
    }

    /**
     * 交给宿主用系统默认程序打开一个路径。
     * @param ctx - 客户端根上下文。
     * @param path - 宿主机上的绝对路径。
     * @returns 宿主是否受理。
     */
    async function openWithDefaultApp(ctx, path) {
      const result = await ctx.remote.session.openWorkspacePath({ path });
      // 宿主成功时回的是 `{ opened: true }`；不同版本可能多包一层 `ok`。
      if (result?.opened !== true && result?.ok !== true) {
        console.warn(`[${NS}] 宿主没有受理原生打开：`, path, result);
        return false;
      }
      return true;
    }

    /**
     * 交给系统默认浏览器打开一个链接。
     *
     * 和 DSH 自己「在外部打开」那个按钮同一套做法
     * （`dsh-client-ui-sidebar-browser` 里同样是 `window.open(url, "_blank", …)`）：
     * 桌面端会经宿主的 windowOpenHandler 落到系统浏览器上。
     *
     * 注意：带 `noopener,noreferrer` 时 `window.open` 正常也返回 null，
     * 所以不拿返回值判断成败。
     * @param url - 要打开的 http(s) / mailto 链接。
     */
    function openInDefaultBrowser(url) {
      try {
        window.open(url, "_blank", "noopener,noreferrer");
      } catch (error) {
        console.warn(`[${NS}] 调用 window.open 失败：`, url, error);
      }
    }

    /**
     * 客户端插件主体：装一个捕获阶段的点击拦截。
     * @param ctx - 客户端根上下文。
     */
    function apply(ctx) {
      /**
       * 捕获阶段拦下两类点击，分别改走系统通道。
       * @param event - 文档上捕获到的点击事件。
       */
      function onClickCapture(event) {
        if (event.defaultPrevented) return;
        if (event.button !== 0) return;
        if (PASSTHROUGH_MODIFIERS.some((key) => event[key] === true)) return;

        const target = event.target;
        if (!(target instanceof Element)) return;

        // ---- ① 链接：交给系统默认浏览器 ----
        // 先判链接再判卡片：万一卡片整体被包成 <a>，也不至于把卡片那条路挡死，
        // 所以这里 url 取不到时**不 return**，继续往下走卡片判断。
        const anchor = target.closest("a[href]");
        if (anchor !== null) {
          const url = urlOf(anchor);
          if (url !== null) {
            event.preventDefault();
            event.stopPropagation();
            openInDefaultBrowser(url);
            return;
          }
        }

        // ---- ② 交付卡片：交给系统默认程序 ----
        const card = target.closest(CARD_SELECTOR);
        if (card === null) return;

        const previewButton = findPreviewButton(card);
        if (previewButton === null) return;

        // 卡片右下角的动作按钮是独立的 <button>（原生打开 / 在文件夹中显示），
        // 点到它们一律放行，只有当这一下不是落在别的按钮上时才接管。
        const clickedButton = target.closest("button");
        if (clickedButton !== null && clickedButton !== previewButton) return;

        // 路径取「这一下真正点到的那个按钮」，避免卡片里出现多个文件时认错。
        const path = pathOf(clickedButton ?? previewButton);
        if (path === null) return;

        event.preventDefault();
        event.stopPropagation();

        openWithDefaultApp(ctx, path).catch((error) => {
          console.warn(`[${NS}] 原生打开调用异常：`, path, error);
        });
      }

      ctx.effect(() => {
        document.addEventListener("click", onClickCapture, true);
        return () => document.removeEventListener("click", onClickCapture, true);
      }, `${NS}: deliverable card click -> system default app; external link -> system default browser`);
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  }
});
