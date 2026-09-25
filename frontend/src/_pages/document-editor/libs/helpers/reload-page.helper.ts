// Loads the page again from the server. Its own module so tests can replace
// it: jsdom neither navigates nor lets location.reload be spied on.
const reloadPage = (): void => {
  window.location.reload();
};

export { reloadPage };
