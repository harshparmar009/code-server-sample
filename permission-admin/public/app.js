const repositorySelect =
      document.getElementById(
        "repository"
      );

    const usernameSelect =
      document.getElementById(
        "username"
      );

    const permissionList =
      document.getElementById(
        "permissionList"
      );

    const message =
      document.getElementById(
        "message"
      );

    const summary =
      document.getElementById(
        "summary"
      );

    const rwCount =
      document.getElementById(
        "rwCount"
      );

    const roCount =
      document.getElementById(
        "roCount"
      );

    const noneCount =
      document.getElementById(
        "noneCount"
      );

    const savedAtElement =
      document.getElementById(
        "savedAt"
      );

    const createUserForm =
      document.getElementById(
        "createUserForm"
      );

    const newDisplayNameInput =
      document.getElementById(
        "newDisplayName"
      );

    const newUsernameInput =
      document.getElementById(
        "newUsername"
      );

    const newPasswordInput =
      document.getElementById(
        "newPassword"
      );
    const togglePasswordButton =
  document.getElementById("togglePassword");  

    const createUserButton =
      document.getElementById(
        "createUserButton"
      );

    const createUserMessage =
      document.getElementById(
        "createUserMessage"
      );

    const createdUserResult =
      document.getElementById(
        "createdUserResult"
      );
    
    togglePasswordButton.addEventListener(
        "click",
        () => {
          const isHidden =
            newPasswordInput.type === "password";

          newPasswordInput.type =
            isHidden ? "text" : "password";

          togglePasswordButton.textContent =
            isHidden ? "🙈" : "👁️";

          togglePasswordButton.title =
            isHidden
              ? "Hide password"
              : "Show password";

          togglePasswordButton.setAttribute(
            "aria-label",
            togglePasswordButton.title
          );
        }
      );  

    let currentItems = [];

    function showMessage(
      text,
      type = ""
    ) {
      message.textContent = text;
      message.className = type;
    }

    function showCreateUserMessage(
      text,
      type = ""
    ) {
      createUserMessage.textContent = text;
      createUserMessage.className = type;
    }

    function escapeHtml(value) {
      return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
    }

    function getPermissionLabel(
      permission
    ) {
      const labels = {
        rw: "Read/Write",
        ro: "Read Only",
        none: "No Access",
      };

      return (
        labels[permission] ||
        permission
      );
    }

    function formatSavedAt(savedAt) {
      if (!savedAt) {
        return "Not saved yet";
      }

      const date =
        new Date(savedAt);

      if (
        Number.isNaN(
          date.getTime()
        )
      ) {
        return savedAt;
      }

      return date.toLocaleString();
    }

    function updateSummary(
      items,
      savedAt
    ) {
      const counts = {
        rw: 0,
        ro: 0,
        none: 0,
      };

      for (const item of items) {
        if (
          Object.hasOwn(
            counts,
            item.permission
          )
        ) {
          counts[
            item.permission
          ] += 1;
        }
      }

      rwCount.textContent =
        counts.rw;

      roCount.textContent =
        counts.ro;

      noneCount.textContent =
        counts.none;

      savedAtElement.textContent =
        formatSavedAt(savedAt);

      summary.hidden = false;
    }

    function resetSummary() {
      currentItems = [];

      rwCount.textContent = "0";
      roCount.textContent = "0";
      noneCount.textContent = "0";

      savedAtElement.textContent =
        "Not saved yet";

      summary.hidden = true;
    }

    function createPermissionRow(
      item
    ) {
      const encodedPath =
        encodeURIComponent(
          item.path
        );

      const icon =
        item.type === "folder"
          ? "📁"
          : "📄";

      const inputName =
        `permission-${encodedPath}`;

      return `
        <div
          class="permission-row"
          data-path="${
            escapeHtml(
              item.path
            )
          }"
        >
          <div class="path-cell">
            <span class="path-icon">
              ${icon}
            </span>

            <span class="path-name">
              ${
                escapeHtml(
                  item.path
                )
              }
            </span>
          </div>

          <label
            class="radio-cell"
            title="Read and modify"
          >
            <input
              type="radio"
              name="${inputName}"
              value="rw"
              data-path="${encodedPath}"
              ${
                item.permission === "rw"
                  ? "checked"
                  : ""
              }
            />
          </label>

          <label
            class="radio-cell"
            title="Read but do not modify"
          >
            <input
              type="radio"
              name="${inputName}"
              value="ro"
              data-path="${encodedPath}"
              ${
                item.permission === "ro"
                  ? "checked"
                  : ""
              }
            />
          </label>

          <label
            class="radio-cell"
            title="Block access"
          >
            <input
              type="radio"
              name="${inputName}"
              value="none"
              data-path="${encodedPath}"
              ${
                item.permission === "none"
                  ? "checked"
                  : ""
              }
            />
          </label>
        </div>
      `;
    }

    function renderPermissions(
      items,
      savedAt = null
    ) {
      currentItems = items;

      if (
        !Array.isArray(items) ||
        items.length === 0
      ) {
        permissionList.innerHTML = `
          <div class="empty-state">
            No files or folders found.
          </div>
        `;

        updateSummary(
          [],
          savedAt
        );

        return;
      }

      permissionList.innerHTML =
        items
          .map(
            createPermissionRow
          )
          .join("");

      updateSummary(
        items,
        savedAt
      );
    }

    async function getJsonResponse(
      response
    ) {
      let data;

      try {
        data =
          await response.json();
      } catch {
        throw new Error(
          `Server returned HTTP ${
            response.status
          } instead of JSON.`
        );
      }

      return data;
    }

    function setControlsDisabled(
      disabled
    ) {
      repositorySelect.disabled =
        disabled;

      usernameSelect.disabled =
        disabled;
    }

    async function loadUsers({
      selectedUsername = "",
    } = {}) {
      usernameSelect.disabled = true;

      usernameSelect.innerHTML = `
        <option value="">
          Loading users...
        </option>
      `;

      const response =
        await fetch("/api/users");

      const data =
        await getJsonResponse(response);

      if (!response.ok) {
        throw new Error(
          data.error ||
          data.message ||
          "Unable to load users."
        );
      }

      const users =
        Array.isArray(data.users)
          ? data.users
          : [];

      usernameSelect.innerHTML = "";

      for (const user of users) {
        const option =
          document.createElement(
            "option"
          );

        option.value =
          user.value || user.username;

        option.textContent =
          user.label ||
          user.displayName ||
          user.username;

        usernameSelect.appendChild(option);
      }

      if (!users.length) {
        usernameSelect.innerHTML = `
          <option value="">
            No users found
          </option>
        `;
      } else if (
        selectedUsername &&
        users.some(
          (user) =>
            (user.value || user.username) ===
            selectedUsername
        )
      ) {
        usernameSelect.value =
          selectedUsername;
      }

      usernameSelect.disabled = false;
      return users;
    }

    async function loadRepositories() {
      setControlsDisabled(true);
      resetSummary();

      repositorySelect.innerHTML = `
        <option value="">
          Loading repositories...
        </option>
      `;

      permissionList.innerHTML = `
        <div class="loading-state">
          Loading repositories...
        </div>
      `;

      const username =
        usernameSelect.value;

      showMessage(
        `Reading Git repositories for ${username}...`,
        "loading"
      );

      try {

        const query =
          new URLSearchParams({
            user: username,
          });

        const response =
          await fetch(
            `/api/repositories?${query.toString()}`
          );

        const data =
          await getJsonResponse(
            response
          );

        if (!response.ok) {
          throw new Error(
            data.error ||
            data.message ||
            "Unable to load repositories."
          );
        }

        repositorySelect.innerHTML = `
          <option value="">
            Select a repository
          </option>
        `;

        for (
          const repository of
          data.repositories
        ) {
          const option =
            document.createElement(
              "option"
            );

          option.value =
            repository.name;

          option.textContent =
            repository.name;

          repositorySelect
            .appendChild(option);
        }

        if (
          !data.repositories.length
        ) {
          permissionList.innerHTML = `
            <div class="empty-state">
              No Git repositories were found
              for this user.
            </div>
          `;

          showMessage(
            "No Git repositories found.",
            "error"
          );

          return;
        }

        permissionList.innerHTML = `
          <div class="empty-state">
            Select a repository.
          </div>
        `;

        showMessage(
          `${
            data.repositories.length
          } Git repositories loaded.`,
          "success"
        );
      } finally {
        setControlsDisabled(false);
      }
    }

    async function loadPermissions({
      showLoadingMessage = true,
    } = {}) {
      const repository =
        repositorySelect.value;

      const username =
        usernameSelect.value;

      if (!repository) {
        resetSummary();

        permissionList.innerHTML = `
          <div class="empty-state">
            Select a repository.
          </div>
        `;

        showMessage(
          "Select a repository first."
        );

        return;
      }

      setControlsDisabled(true);

      if (showLoadingMessage) {
        permissionList.innerHTML = `
          <div class="loading-state">
            Loading saved permissions...
          </div>
        `;

        showMessage(
          "Reading saved JSON permissions...",
          "loading"
        );
      }

      try {
        const query =
          new URLSearchParams({
            repository,
            user: username,
          });

        const response =
          await fetch(
            `/api/permissions?${
              query.toString()
            }`
          );

        const data =
          await getJsonResponse(
            response
          );

        if (!response.ok) {
          throw new Error(
            data.error ||
            data.message ||
            "Unable to load permissions."
          );
        }

        renderPermissions(
          data.items,
          data.savedAt
        );
      } finally {
        setControlsDisabled(false);
      }
    }

    async function changePermission({
      targetPath,
      permission,
      row,
    }) {
      const repository =
        repositorySelect.value;

      const username =
        usernameSelect.value;

      if (!repository) {
        showMessage(
          "Select a repository first.",
          "error"
        );

        return;
      }

      row.classList.add(
        "saving"
      );

      setControlsDisabled(true);

      showMessage(
        `Saving ${targetPath} as ${
          getPermissionLabel(
            permission
          )
        }...`,
        "loading"
      );

      try {
        const response =
          await fetch(
            "/api/permissions",
            {
              method: "POST",

              headers: {
                "Content-Type":
                  "application/json",
              },

              body: JSON.stringify({
                repository,
                username,
                targetPath,
                permission,
              }),
            }
          );

        const data =
          await getJsonResponse(
            response
          );

        if (!response.ok) {
          throw new Error(
            data.error ||
            data.message ||
            "Permission save failed."
          );
        }

        /*
         * Reload all saved JSON permissions.
         *
         * A folder permission is also saved for
         * its current child files and folders.
         */
        await loadPermissions({
          showLoadingMessage:
            false,
        });

        showMessage(
          `${targetPath} is now ${
            getPermissionLabel(
              data.permission
            )
          }.`,
          "success"
        );
      } catch (error) {
        showMessage(
          error.message,
          "error"
        );

        /*
         * Restore the last saved JSON values
         * when saving fails.
         */
        try {
          await loadPermissions({
            showLoadingMessage:
              false,
          });
        } catch (
          reloadError
        ) {
          console.error(
            reloadError
          );
        }
      } finally {
        row.classList.remove(
          "saving"
        );

        setControlsDisabled(false);
      }
    }

    async function createUser({
      username,
      displayName,
      password,
    }) {
      const response =
        await fetch(
          "/api/users",
          {
            method: "POST",
            headers: {
              "Content-Type":
                "application/json",
            },
            body: JSON.stringify({
              username,
              displayName,
              password,
            }),
          }
        );

      const data =
        await getJsonResponse(response);

      if (!response.ok) {
        throw new Error(
          data.error ||
          data.message ||
          "Unable to create user."
        );
      }

      return data.user;
    }

    function renderCreatedUser(user) {
      createdUserResult.hidden = false;
      createdUserResult.innerHTML = `
        <div class="user-result-row">
          <span class="user-result-label">Username</span>
          <span>${escapeHtml(user.username)}</span>
        </div>
        <div class="user-result-row">
          <span class="user-result-label">UID / GID</span>
          <span>${escapeHtml(user.uid)} / ${escapeHtml(user.gid)}</span>
        </div>
        <div class="user-result-row">
          <span class="user-result-label">Port</span>
          <span>${escapeHtml(user.hostPort)}</span>
        </div>
        <div class="user-result-row">
          <span class="user-result-label">Container</span>
          <span>${escapeHtml(user.containerName)}</span>
        </div>
        <div class="user-result-row">
          <span class="user-result-label">Workspace</span>
          <span>${escapeHtml(user.workspacePath)}</span>
        </div>
        <div class="user-result-row">
          <span class="user-result-label">Code-server URL</span>
          <span>
            <a href="${escapeHtml(user.url)}" target="_blank" rel="noopener noreferrer">
              ${escapeHtml(user.url)}
            </a>
          </span>
        </div>
      `;
    }

    createUserForm.addEventListener(
      "submit",
      async (event) => {
        event.preventDefault();

        const displayName =
          newDisplayNameInput.value.trim();

        const username =
          newUsernameInput.value
            .trim()
            .toLowerCase();

        const password =
          newPasswordInput.value;

        createdUserResult.hidden = true;
        createdUserResult.innerHTML = "";

        if (
          !/^[a-z][a-z0-9_-]{2,31}$/.test(
            username
          )
        ) {
          showCreateUserMessage(
            "Username must start with a lowercase letter and contain only lowercase letters, numbers, underscores or hyphens.",
            "error"
          );
          return;
        }

        createUserButton.disabled = true;
        newDisplayNameInput.disabled = true;
        newUsernameInput.disabled = true;
        newPasswordInput.disabled = true;

        showCreateUserMessage(
          `Creating user ${username}...`,
          "loading"
        );

        try {
          const user =
            await createUser({
              username,
              displayName,
              password,
            });

          showCreateUserMessage(
            `User ${user.displayName} was created successfully.`,
            "success"
          );

          renderCreatedUser(user);

          await loadUsers({
            selectedUsername: user.username,
          });

          await loadRepositories();

          createUserForm.reset();
        } catch (error) {
          showCreateUserMessage(
            error.message,
            "error"
          );
        } finally {
          createUserButton.disabled = false;
          newDisplayNameInput.disabled = false;
          newUsernameInput.disabled = false;
          newPasswordInput.disabled = false;
        }
      }
    );

    permissionList.addEventListener(
      "change",
      async (event) => {
        const input =
          event.target;

        if (
          !(
            input instanceof
            HTMLInputElement
          ) ||
          input.type !== "radio"
        ) {
          return;
        }

        const encodedPath =
          input.dataset.path;

        if (!encodedPath) {
          return;
        }

        const targetPath =
          decodeURIComponent(
            encodedPath
          );

        const row =
          input.closest(
            ".permission-row"
          );

        if (!row) {
          return;
        }

        await changePermission({
          targetPath,
          permission:
            input.value,
          row,
        });
      }
    );

    repositorySelect.addEventListener(
      "change",
      async () => {
        try {
          await loadPermissions();

          if (
            repositorySelect.value
          ) {
            showMessage(
              "Saved permissions loaded.",
              "success"
            );
          }
        } catch (error) {
          resetSummary();

          permissionList.innerHTML = `
            <div class="empty-state">
              ${
                escapeHtml(
                  error.message
                )
              }
            </div>
          `;

          showMessage(
            error.message,
            "error"
          );
        }
      }
    );

   usernameSelect.addEventListener(
      "change",
      async () => {
        repositorySelect.value = "";

        resetSummary();

        try {
          await loadRepositories();
        } catch (error) {
          showMessage(
            error.message,
            "error"
          );
        }
      }
    );

    async function initializePage() {
  try {
    await loadUsers();
    await loadRepositories();
  } catch (error) {
    showMessage(
      error.message,
      "error"
    );

    permissionList.innerHTML = `
      <div class="empty-state">
        ${
          escapeHtml(
            error.message
          )
        }
      </div>
    `;
  }
}

initializePage();
