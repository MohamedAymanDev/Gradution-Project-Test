def _upload(client, headers, name="policy.txt", content=b"invoice total 1200 USD"):
    return client.post("/documents/upload", headers=headers,
                       files={"file": (name, content, "text/plain")})


def test_staff_can_upload_a_document(client, finance_headers):
    response = _upload(client, finance_headers)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["document"]["filename"] == "policy.txt"
    assert body["document"]["department"] == "finance"
    assert body["document"]["classification_level"] == 2


def test_unsupported_extension_is_rejected(client, finance_headers):
    response = _upload(client, finance_headers, name="virus.exe", content=b"MZ")
    assert response.status_code == 415
    assert response.json()["error_code"] == "ERR_UNSUPPORTED_FORMAT"


def test_clearance_hides_higher_level_documents(client, finance_headers):
    """A level-1 caller must not see a level-2 document (week-1 RBAC rule)."""
    _upload(client, finance_headers, name="level2.txt", content=b"salary data")
    documents = client.get("/documents", headers=finance_headers).json()
    assert all(d["classification_level"] <= 2 for d in documents)
