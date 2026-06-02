import '@testing-library/jest-dom'

// jsdom doesn't implement <dialog> — polyfill the methods
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '')
}
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open')
}
