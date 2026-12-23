// Page visibility and focus changes, which must release held input and stop the clock.

export function watchLifecycle({ doc, win, scope, onInterrupt, onReturn }) {
    scope.listen(doc, 'visibilitychange', () => {
        if (doc.visibilityState === 'hidden') onInterrupt('the tab was hidden');
        else onReturn();
    });
    scope.listen(win, 'blur', () => onInterrupt('the window lost focus'));
    scope.listen(win, 'focus', () => onReturn());
}
