package com.mirro.api.domain;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;

@Converter(autoApply = true)
public class BoardRoleConverter implements AttributeConverter<BoardRole, String> {

    @Override
    public String convertToDatabaseColumn(BoardRole attribute) {
        return attribute == null ? null : attribute.getValue();
    }

    @Override
    public BoardRole convertToEntityAttribute(String dbData) {
        return dbData == null ? null : BoardRole.fromValue(dbData);
    }
}
