package operatorattachments

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strings"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	"github.com/jackc/pgx/v5"
)

const (
	maxAttachmentBytes = 10 * 1024 * 1024
	maxUploadBodyBytes = maxAttachmentBytes + 64*1024
)

type UploadStorage interface {
	Upload(context.Context, string, string, io.Reader) error
	Remove(context.Context, string) error
}

func (h *Handler) PostUpload(w http.ResponseWriter, request *http.Request) {
	principal, ok := auth.UserFromContext(request.Context())
	if !ok {
		writeText(w, http.StatusForbidden, "Acesso negado.", "")
		return
	}

	tx, err := database.BeginAuthenticated(request.Context(), h.pool, principal, request.Header)
	if err != nil {
		writeText(w, http.StatusServiceUnavailable, "NÃ£o foi possÃ­vel anexar o arquivo.", "no-store")
		return
	}
	defer rollback(tx)
	var allowed bool
	if err := tx.QueryRow(request.Context(), `select private.operator_attachment_access_allowed()`).Scan(&allowed); err != nil {
		writeText(w, http.StatusServiceUnavailable, "NÃ£o foi possÃ­vel anexar o arquivo.", "no-store")
		return
	}
	if !allowed {
		writeText(w, http.StatusForbidden, "Acesso negado.", "")
		return
	}

	request.Body = http.MaxBytesReader(w, request.Body, maxUploadBodyBytes)
	if err := request.ParseMultipartForm(maxAttachmentBytes); err != nil {
		requestID := request.URL.Query().Get("request_id")
		if isTooLarge(err) {
			redirectUpload(w, requestID, "tamanho")
		} else if validRequestID(requestID) {
			redirectUpload(w, requestID, "erro")
		} else {
			writeText(w, http.StatusBadRequest, "FormulÃ¡rio invÃ¡lido.", "")
		}
		return
	}
	if request.MultipartForm != nil {
		defer request.MultipartForm.RemoveAll()
	}
	requestID := request.FormValue("request_id")
	if !validRequestID(requestID) {
		writeText(w, http.StatusBadRequest, "Pedido invÃ¡lido.", "")
		return
	}

	var visibleID string
	if err := tx.QueryRow(request.Context(), `select id::text from public.customer_requests where id::text = lower($1) limit 1`, requestID).Scan(&visibleID); errors.Is(err, pgx.ErrNoRows) {
		writeText(w, http.StatusNotFound, "Pedido nÃ£o encontrado.", "")
		return
	} else if err != nil {
		writeText(w, http.StatusServiceUnavailable, "NÃ£o foi possÃ­vel anexar o arquivo.", "no-store")
		return
	}
	if err := tx.Commit(request.Context()); err != nil {
		writeText(w, http.StatusServiceUnavailable, "NÃ£o foi possÃ­vel anexar o arquivo.", "no-store")
		return
	}

	storage, ok := h.storage.(UploadStorage)
	if !ok || storage == nil {
		redirectUpload(w, requestID, "erro")
		return
	}
	file, _, err := request.FormFile("file")
	if err != nil {
		redirectUpload(w, requestID, "erro")
		return
	}
	defer file.Close()
	fileBytes, err := io.ReadAll(io.LimitReader(file, maxAttachmentBytes+1))
	if err != nil || len(fileBytes) == 0 {
		redirectUpload(w, requestID, "erro")
		return
	}
	if len(fileBytes) > maxAttachmentBytes {
		redirectUpload(w, requestID, "tamanho")
		return
	}
	mimeType, extension := sniffAttachment(fileBytes)
	if mimeType == "" {
		redirectUpload(w, requestID, "tipo")
		return
	}
	fileID, err := randomUUID()
	if err != nil {
		redirectUpload(w, requestID, "erro")
		return
	}
	objectPath := fmt.Sprintf("requests/%s/%s.%s", strings.ToLower(requestID), fileID, extension)
	if err := storage.Upload(request.Context(), objectPath, mimeType, bytes.NewReader(fileBytes)); err != nil {
		_ = storage.Remove(context.WithoutCancel(request.Context()), objectPath)
		redirectUpload(w, requestID, "erro")
		return
	}
	registerTx, err := database.BeginAuthenticated(request.Context(), h.pool, principal, request.Header)
	if err != nil {
		_ = storage.Remove(context.WithoutCancel(request.Context()), objectPath)
		redirectUpload(w, requestID, "erro")
		return
	}
	defer rollback(registerTx)
	var stillAllowed bool
	if err := registerTx.QueryRow(request.Context(), `select private.operator_attachment_access_allowed()`).Scan(&stillAllowed); err != nil {
		_ = storage.Remove(context.WithoutCancel(request.Context()), objectPath)
		writeText(w, http.StatusServiceUnavailable, "NÃ£o foi possÃ­vel anexar o arquivo.", "no-store")
		return
	}
	if !stillAllowed {
		_ = storage.Remove(context.WithoutCancel(request.Context()), objectPath)
		writeText(w, http.StatusForbidden, "Acesso negado.", "")
		return
	}
	_, err = registerTx.Exec(request.Context(), `select public.register_operator_request_attachment($1::uuid, $2::text, $3::text, $4::bigint)`, requestID, objectPath, mimeType, len(fileBytes))
	if err != nil {
		_ = storage.Remove(context.WithoutCancel(request.Context()), objectPath)
		redirectUpload(w, requestID, "erro")
		return
	}
	if err := registerTx.Commit(request.Context()); err != nil {
		_ = storage.Remove(context.WithoutCancel(request.Context()), objectPath)
		redirectUpload(w, requestID, "erro")
		return
	}
	redirectUpload(w, requestID, "1")
}

func validRequestID(id string) bool { return attachmentIDPattern.MatchString(id) }

func redirectUpload(w http.ResponseWriter, id, flag string) {
	if !validRequestID(id) {
		w.Header().Set("Location", "/operador/atendimentos?anexo="+url.QueryEscape(flag))
	} else {
		w.Header().Set("Location", "/operador/atendimentos?pedido="+url.QueryEscape(id)+"&anexo="+url.QueryEscape(flag)+"#detalhe")
	}
	w.WriteHeader(http.StatusSeeOther)
}

func isTooLarge(err error) bool {
	var maxBytesError *http.MaxBytesError
	return errors.As(err, &maxBytesError) || errors.Is(err, multipart.ErrMessageTooLarge)
}

func sniffAttachment(data []byte) (mimeType, extension string) {
	switch {
	case len(data) >= 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff:
		return "image/jpeg", "jpg"
	case len(data) >= 4 && data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4e && data[3] == 0x47:
		return "image/png", "png"
	case len(data) >= 4 && data[0] == 0x25 && data[1] == 0x50 && data[2] == 0x44 && data[3] == 0x46:
		return "application/pdf", "pdf"
	default:
		return "", ""
	}
}

func randomUUID() (string, error) {
	var value [16]byte
	if _, err := rand.Read(value[:]); err != nil {
		return "", err
	}
	value[6] = (value[6] & 0x0f) | 0x40
	value[8] = (value[8] & 0x3f) | 0x80
	encoded := hex.EncodeToString(value[:])
	return encoded[:8] + "-" + encoded[8:12] + "-" + encoded[12:16] + "-" + encoded[16:20] + "-" + encoded[20:], nil
}
